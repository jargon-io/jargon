import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { lfLines, readPackManifest, stagePackTable, tatoebaExcludedRefs, withPackSchema } from "@jargon/build";
import { pickSample } from "./sample-coverage.ts";
import { snapshotHints } from "./snapshot-hints.ts";
import type { Input, Lexeme, Point, Sample, Token } from "./annotation.ts";

const segmenter = new Intl.Segmenter("ja", { granularity: "word" });

async function analyzerHints(path: string | undefined, samples: { sourceRef: string; text: string }[]) {
  const hints = new Map<string, Token[]>();
  if (path === undefined) return hints;
  const selected = new Map(samples.map(({ sourceRef, text }) => [sourceRef, text]));
  for await (const line of lfLines(createReadStream(path))) {
    const { sourceRef, text, tokens } = JSON.parse(line) as Pick<Sample, "sourceRef" | "text" | "tokens">;
    if (selected.get(sourceRef) !== text) continue;
    if (hints.has(sourceRef) || !tokens.length || tokens.some(({ position }, i) => position !== i)
      || tokens.map(({ surface }) => surface).join("") !== text) {
      throw new Error(`Invalid or duplicate analyzer tokens for sentence ${sourceRef}`);
    }
    hints.set(sourceRef, tokens);
  }
  return hints;
}

async function main() {
  const { positionals: [ja, tatoeba, output], values } = parseArgs({
    allowPositionals: true, options: {
      size: { type: "string", default: "7000" }, grammar: { type: "string" }, hints: { type: "string" },
      "snapshot-hints": { type: "string" },
    },
  });
  const url = process.env.DATABASE_URL;
  const size = Number(values.size);
  if (!url || !ja || !tatoeba || !output || !values.grammar || !Number.isSafeInteger(size) || size < 1) {
    throw new Error("Set DATABASE_URL and pass JA_PACK TATOEBA_PACK OUTPUT --grammar POINTS.json [--size 7000] [--hints TOKENS.jsonl | --snapshot-hints SNAPSHOT.jsonl.gz]");
  }
  if (values.hints && values["snapshot-hints"]) throw new Error("Use either --hints or --snapshot-hints");
  const [dictionary, corpus] = await Promise.all([readPackManifest(ja), readPackManifest(tatoeba)]);
  if (dictionary.id !== "ja" || corpus.id !== "tatoeba") throw new Error("Expected ja and Tatoeba packs");
  const grammar = JSON.parse(await readFile(values.grammar, "utf8")) as Point[];
  if (!Array.isArray(grammar)) throw new Error("Expected an array of grammar points");
  const { input, covered, fallbackHints } = await withPackSchema(url, async (db) => {
    for (const name of ["lexeme", "lexeme_frequency", "written_form", "reading", "sense", "gloss", "tag", "sense_tag"]) {
      await stagePackTable(db, ja, dictionary, name, `sample_${name}`);
    }
    for (const name of ["sentence", "translation", "sentence_hidden"]) {
      await stagePackTable(db, tatoeba, corpus, name, `sample_${name}`);
    }
    await db`CREATE INDEX ON sample_sentence (id)`;
    await db`CREATE INDEX ON sample_translation (sentence_id)`;
    const exclusions = tatoebaExcludedRefs(corpus);
    const sentences = await db<{ id: number; text: string }[]>`
      WITH translated AS (
        SELECT DISTINCT t.sentence_id FROM sample_translation t
        JOIN sample_sentence e ON e.id = t.translation_id AND e.language = 'en'
        LEFT JOIN sample_sentence_hidden h ON h.sentence_id = e.id
        WHERE h.sentence_id IS NULL
      )
      SELECT s.id, s.text FROM sample_sentence s JOIN translated t ON t.sentence_id = s.id
      WHERE s.source_id = ${corpus.id} AND s.language = 'ja' AND s.text <> '' AND s.source_ref <> ALL(${exclusions}::text[])
        AND NOT EXISTS (SELECT FROM sample_sentence_hidden h WHERE h.sentence_id = s.id)`;
    const ranked = await db<{ id: number; forms: string[] }[]>`
      WITH frequency AS (
        SELECT l.id, max(f.value) AS zipf FROM sample_lexeme l JOIN sample_lexeme_frequency f ON f.lexeme_id = l.id
        WHERE l.kind = 'word' AND l.source_id = 'jmdict' AND f.scheme = 'zipf'
        GROUP BY l.id
      )
      SELECT f.id, array_agg(w.text ORDER BY w.position, w.id) AS forms FROM frequency f
      JOIN sample_written_form w ON w.lexeme_id = f.id
      GROUP BY f.id, f.zipf ORDER BY f.zipf DESC, f.id`;
    const { sample, eligible, covered } = pickSample(sentences, ranked, size);
    const chosen = await db<(Omit<Sample, "gold" | "tokens"> & { id: number })[]>`
      SELECT s.id, s.source_id AS corpus, s.source_ref AS "sourceRef", s.text, s.author, s.license,
        jsonb_agg(jsonb_build_object('text', e.text, 'source', e.source_id, 'ref', e.source_ref,
          'author', e.author, 'license', e.license) ORDER BY e.id) AS translations
      FROM sample_sentence s JOIN sample_translation t ON t.sentence_id = s.id
      JOIN sample_sentence e ON e.id = t.translation_id AND e.language = 'en'
      LEFT JOIN sample_sentence_hidden h ON h.sentence_id = e.id
      WHERE s.id = ANY(${sample.map(({ id }) => id)}::int[]) AND h.sentence_id IS NULL
      GROUP BY s.id, s.source_id, s.source_ref, s.text, s.author, s.license`;
    const hints = values["snapshot-hints"]
      ? await snapshotHints(values["snapshot-hints"], chosen) : await analyzerHints(values.hints, chosen);
    const byId = new Map(chosen.map(({ id, ...row }) => [id, row]));
    const samples = sample.map(({ id }): Sample => {
      const sentence = byId.get(id)!;
      const tokens = hints.get(sentence.sourceRef) ?? [...segmenter.segment(sentence.text)].map(({ segment }, position) =>
        ({ position, surface: segment, reading: null, pos: null, inflection: null }));
      return { ...sentence, gold: false, tokens };
    });
    const lexicon = await db<Lexeme[]>`
      WITH written AS (
        SELECT lexeme_id, array_agg(text ORDER BY position, id) AS forms FROM sample_written_form GROUP BY lexeme_id
      ), readings AS (
        SELECT lexeme_id, array_agg(text ORDER BY position, id) AS readings FROM sample_reading WHERE system = 'kana' GROUP BY lexeme_id
      ), pos AS (
        SELECT t.sense_id, array_agg(coalesce(d.description, t.tag) ORDER BY t.ord) AS tags
        FROM sample_sense_tag t LEFT JOIN sample_tag d ON d.source_id = t.source_id AND d.code = t.tag
        WHERE t.kind = 'pos' GROUP BY t.sense_id
      ), gloss AS (
        SELECT sense_id, array_agg(text ORDER BY position, id) AS texts
        FROM sample_gloss WHERE language = 'en' GROUP BY sense_id
      ), senses AS (
        SELECT s.lexeme_id, jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'pos', coalesce(p.tags, '{}'), 'glosses', coalesce(g.texts, '{}'),
          'info', nullif(s.source_data::jsonb -> 'info', '[]'::jsonb)))
          ORDER BY s.position, s.id) AS senses
        FROM sample_sense s LEFT JOIN pos p ON p.sense_id = s.id LEFT JOIN gloss g ON g.sense_id = s.id GROUP BY s.lexeme_id
      )
      SELECT l.source_id || '/' || l.source_ref AS entry, coalesce(w.forms, '{}') AS forms,
        coalesce(r.readings, '{}') AS readings, coalesce(s.senses, '[]') AS senses
      FROM sample_lexeme l LEFT JOIN written w ON w.lexeme_id = l.id
      LEFT JOIN readings r ON r.lexeme_id = l.id LEFT JOIN senses s ON s.lexeme_id = l.id
      ORDER BY l.source_id, l.source_ref`;
    const input: Input = {
      dataset: `${dictionary.id}@${dictionary.contentHash}/${corpus.id}@${corpus.contentHash}`,
      lexiconContentHash: dictionary.contentHash,
      counts: [{ corpus: corpus.id, available: eligible, sampled: samples.length, gold: 0 }],
      sources: [...dictionary.sources, ...corpus.sources].map(({ id, url, license, attribution }) => ({ id, url, license, attribution })),
      samples, lexicon: [...lexicon], grammar,
    };
    return { input, covered, fallbackHints: chosen.length - hints.size };
  });
  await writeFile(output, JSON.stringify(input) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ ...input.counts[0], candidateWords: covered, fallbackHints }, null, 2));
}

if (import.meta.main) await main();
