import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";
import { allUnits, hash, isFullModelId, validate, type Annotation } from "@jargon/annotate";
import {
  buildPack, CopyRows, insertSource, packContentHash, packCopySuffix, readPackManifest, stagePackTable,
  tatoebaExcludedRefs, type Db, type PackManifest,
} from "@jargon/build";
import { kanaKey, type Input } from "./annotation.ts";

const license = "CC-BY-SA-4.0";
const licenseUrl = "https://creativecommons.org/licenses/by-sa/4.0/";
const task = "sentence-annotations";
const method = "languages/ja/src/annotation.ts";
const project = "https://github.com/jargon-io/jargon";
const kanaOnly = /^[\u3041-\u309f\u30a1-\u30ff]+$/u;
const tokenColumns = ["source_id", "sentence_id", "position", "surface", "reading", "lexeme_id"] as const;
const spanColumns = ["source_id", "sentence_id", "position", "length", "lexeme_id"] as const;
const senseColumns = ["source_id", "sentence_id", "position", "length", "sense_id"] as const;
const annotationTables = {
  ja: ["lexeme", "sense", "gloss", "reading", "written_form"],
  tatoeba: ["sentence", "sentence_hidden", "translation"],
} as const;
type Dependency = keyof typeof annotationTables;

type Record = { key: string; annotation: Annotation };
type AnalyzerInput = Pick<Input, "dataset" | "samples">;
const recipe = ({ prompt, route, grammarRule }: Annotation["by"]) => JSON.stringify([prompt, route, grammarRule]);

function readRecords(input: Buffer): Annotation[] {
  const seen = new Set<string>();
  const records = input.toString("utf8").trimEnd().split("\n").map((line, i) => {
    const { key, annotation } = JSON.parse(line) as Record;
    if (typeof annotation?.text !== "string" || key !== hash(annotation.text) || seen.has(key)) {
      throw new Error(`Invalid or duplicate sentence key on line ${i + 1}`);
    }
    const { by } = annotation;
    if (!isFullModelId(by?.model) || typeof by.prompt !== "string" || !by.prompt ||
        typeof by.lexicon !== "string" || !/^ja@[0-9a-f]{64}$/u.test(by.lexicon)) {
      throw new Error(`Line ${i + 1} needs a full model ID, a prompt version and a ja pack hash`);
    }
    seen.add(key);
    return { ...validate(annotation, annotation.text), by, text: annotation.text };
  });
  return records;
}

function checkDependency(id: Dependency, current: PackManifest, expected: string, original?: PackManifest) {
  if (current.contentHash === expected) return;
  if (!original) throw new Error(`Expected the original ${id} manifest at ${expected}`);
  const { contentHash, ...content } = original;
  if (contentHash !== expected || packContentHash(content) !== expected) {
    throw new Error(`Expected the original ${id} manifest at ${expected}`);
  }
  for (const table of annotationTables[id]) {
    const file = table + packCopySuffix;
    // Packs omit COPY files for empty tables, including sentence_hidden.
    if (current.files[file] !== original.files[file]) {
      throw new Error(`Annotation dependency ${id} differs in the ${table} table`);
    }
  }
}

async function stageDependencies(db: Db, ja: string, dictionary: PackManifest, tatoeba: string, corpus: PackManifest) {
  await stagePackTable(db, ja, dictionary, "lexeme", "annotation_lexeme");
  await stagePackTable(db, ja, dictionary, "sense", "annotation_sense");
  await stagePackTable(db, ja, dictionary, "reading", "annotation_reading");
  await stagePackTable(db, ja, dictionary, "written_form", "annotation_form");
  await stagePackTable(db, tatoeba, corpus, "sentence", "annotation_sentence");
  await stagePackTable(db, tatoeba, corpus, "sentence_hidden", "annotation_hidden");
  await stagePackTable(db, tatoeba, corpus, "translation", "annotation_translation");
  await db`CREATE INDEX ON annotation_sentence (id)`;
  await db`CREATE INDEX ON annotation_translation (sentence_id)`;
}

type Originals = {
  ja?: PackManifest | readonly PackManifest[];
  tatoeba?: PackManifest | readonly PackManifest[];
};

function findOriginal(list: PackManifest | readonly PackManifest[] | undefined, expected: string): PackManifest | undefined {
  if (!list) return undefined;
  return "contentHash" in list ? list : list.find(({ contentHash }) => contentHash === expected);
}

export async function writeAnnotationPack(
  url: string, output: string, ja: string, tatoeba: string, input: Buffer, distribution = "", analyzerInput?: AnalyzerInput,
  originals?: Originals,
) {
  const [dictionary, corpus] = await Promise.all([readPackManifest(ja), readPackManifest(tatoeba)]);
  if (dictionary.id !== "ja" || corpus.id !== "tatoeba" || dictionary.rowCounts.sentence ||
      corpus.rowCounts.lexeme || corpus.rowCounts.sense || corpus.rowCounts.sentence_token) {
    throw new Error("Expected separate ja dictionary and unannotated Tatoeba sentence packs");
  }
  const records = readRecords(input);
  const lexicons = new Set(records.map(({ by }) => by.lexicon));
  for (const lexicon of lexicons) {
    const expected = lexicon.slice("ja@".length);
    checkDependency("ja", dictionary, expected, findOriginal(originals?.ja, expected));
  }
  if (analyzerInput) {
    const dataset = /^(ja@[0-9a-f]{64})\/tatoeba@([0-9a-f]{64})$/u.exec(analyzerInput.dataset);
    if (!dataset) throw new Error("Analyzer input names different dependency packs");
    const analyzerJa = dataset[1]!.slice("ja@".length);
    checkDependency("ja", dictionary, analyzerJa, findOriginal(originals?.ja, analyzerJa));
    checkDependency("tatoeba", corpus, dataset[2]!, findOriginal(originals?.tatoeba, dataset[2]!));
  }
  const hints = new Map(analyzerInput?.samples.map((sample) => [sample.text, sample.tokens]));
  const inputHash = hash(input);
  const analyzerHash = analyzerInput && hash(JSON.stringify(analyzerInput.samples));
  const version = analyzerHash ? hash(JSON.stringify([inputHash, analyzerHash])) : inputHash;
  const mixed = new Set(records.map(({ by }) => recipe(by))).size > 1;
  const sourceId = (by: Annotation["by"]) =>
    `${task}-${version.slice(0, 16)}-${hash(mixed ? JSON.stringify([by.model, recipe(by)]) : by.model).slice(0, 12)}`;
  const counts = { records: records.length, annotated: 0, missingSentence: 0, missingEntry: 0, invalidReference: 0, grammarOmitted: 0, readingsOmitted: 0, words: 0 };
  const dependencies = [dictionary, corpus].map(({ id, contentHash }) => ({ id, contentHash }));
  const manifest = await buildPack(url, output, { id: "tatoeba-annotations", version, license, dependencies }, async (db) => {
    await stageDependencies(db, ja, dictionary, tatoeba, corpus);
    const refs = tatoebaExcludedRefs(corpus);
    const sentenceRows = await db<{ text: string; id: number }[]>`
      SELECT DISTINCT ON (s.text) s.text, s.id FROM annotation_sentence s
      WHERE s.language = 'ja' AND s.source_id = ${corpus.id}
        AND s.source_ref <> ALL(${refs}::text[])
        AND NOT EXISTS (SELECT FROM annotation_hidden h WHERE h.sentence_id = s.id)
        AND EXISTS (
          SELECT FROM annotation_translation t JOIN annotation_sentence e ON e.id = t.translation_id
          WHERE t.sentence_id = s.id AND e.language = 'en'
            AND NOT EXISTS (SELECT FROM annotation_hidden h WHERE h.sentence_id = e.id)
        )
        AND s.text = ANY(${records.map(({ text }) => text)}::text[])
      ORDER BY s.text, s.id`;
    const sentenceIds = new Map(sentenceRows.map(({ text, id }) => [text, id]));
    const refsUsed = new Set(records.flatMap(({ units }) => [...allUnits(units)].flatMap((unit) => "entry" in unit ? [unit.entry] : [])));
    const words = await db<{ entry: string; id: number; senses: number[]; readings: string[]; forms: string[] }[]>`
      WITH used AS MATERIALIZED (
        SELECT id, source_id || '/' || source_ref AS entry FROM annotation_lexeme
        WHERE source_id || '/' || source_ref = ANY(${[...refsUsed]}::text[])
      ), senses AS (
        SELECT s.lexeme_id, array_agg(s.id ORDER BY s.position, s.id) AS ids
        FROM annotation_sense s JOIN used u ON u.id = s.lexeme_id GROUP BY s.lexeme_id
      ), readings AS (
        SELECT r.lexeme_id, array_agg(r.text ORDER BY r.position, r.id) AS values
        FROM annotation_reading r JOIN used u ON u.id = r.lexeme_id WHERE r.system = 'kana' GROUP BY r.lexeme_id
      ), forms AS (
        SELECT f.lexeme_id, array_agg(f.text ORDER BY f.position, f.id) AS values
        FROM annotation_form f JOIN used u ON u.id = f.lexeme_id GROUP BY f.lexeme_id
      )
      SELECT u.entry, u.id, coalesce(s.ids, '{}') AS senses, coalesce(r.values, '{}') AS readings,
        coalesce(f.values, '{}') AS forms
      FROM used u LEFT JOIN senses s ON s.lexeme_id = u.id LEFT JOIN readings r ON r.lexeme_id = u.id
      LEFT JOIN forms f ON f.lexeme_id = u.id`;
    const entries = new Map(words.map((word) => [word.entry, word]));
    const credit = async (by: Annotation["by"]) => insertSource(db, [
      sourceId(by), "Sentence annotations", "Jargon", by.prompt, `${project}/blob/main/languages/ja/ANNOTATION.md`,
      distribution, inputHash, license, licenseUrl, "A language model chose the word links, senses and dictionary readings.",
    ], { language: "ja", corpus: corpus.id }, {
      kind: "model", task, model: by.model, modelName: by.model,
      ...(by.route === "openrouter" ? { provider: "OpenRouter" } : {}),
      harness: "Jargon annotator", method, methodVersion: by.prompt,
      given: "Sentence text, translations, analyzer tokens and dictionary candidates",
      parameters: {
        lexicon: by.lexicon,
        ...(by.grammarRule ? { grammarRule: by.grammarRule } : {}),
        ...(analyzerHash ? { analyzerInput: analyzerHash } : {}),
      },
    });
    const credited = new Set<string>();
    const linked = new Set<number>();
    const rows = new CopyRows();
    for (const { text, units: roots, grammar, by } of records) {
      const source = sourceId(by);
      const units = [...allUnits(roots)];
      const sentence = sentenceIds.get(text);
      if (sentence === undefined) {
        counts.missingSentence++;
        continue;
      }
      if (units.some((unit) => "entry" in unit && !entries.has(unit.entry))) {
        counts.missingEntry++;
        continue;
      }
      const invalid = units.some((unit) => {
        if (!("entry" in unit)) return false;
        const word = entries.get(unit.entry)!;
        return (unit.sense !== undefined && word.senses[unit.sense - 1] === undefined)
          || (unit.reading !== undefined && !word.readings.includes(unit.reading));
      });
      if (invalid) {
        counts.invalidReference++;
        continue;
      }
      if (!credited.has(source)) {
        await credit(by);
        credited.add(source);
      }
      const chars = [...text];
      const analyzer = hints.get(text) ?? [];
      const surfaces = new Map<string, string>();
      if (analyzer.map(({ surface }) => surface).join("") === text) {
        let start = 0;
        for (const token of analyzer) {
          const end = start + [...token.surface].length;
          if (token.reading) surfaces.set(`${start}:${end}`, kanaKey(token.reading));
          start = end;
        }
      }
      const leaves = units.filter((unit) => !unit.children?.length);
      const positions = new Map(leaves.map(({ span }, i) => [span[0], i]));
      positions.set(chars.length, leaves.length);
      for (const unit of units) {
        const position = positions.get(unit.span[0])!;
        const length = positions.get(unit.span[1])! - position;
        const surface = chars.slice(...unit.span).join("");
        const word = "entry" in unit ? entries.get(unit.entry)! : undefined;
        const reading = "reading" in unit ? unit.reading : undefined;
        const sense = "sense" in unit && unit.sense !== undefined ? word?.senses[unit.sense - 1] : undefined;
        if (length > 1) {
          if (reading) counts.readingsOmitted++;
          if (word) rows.add("sentence_span", spanColumns, source, sentence, position, length, word.id);
        } else {
          // The annotator writes dictionary readings. A conjugated surface needs its own reading.
          const shown = reading && (surface === reading || word?.forms.includes(surface))
            ? reading : surfaces.get(unit.span.join(":"));
          if (reading && !shown) counts.readingsOmitted++;
          const storedReading = kanaOnly.test(surface) ? undefined : shown;
          rows.add("sentence_token", tokenColumns, source, sentence, position, surface, storedReading, word?.id);
        }
        if (sense !== undefined) rows.add("sentence_sense", senseColumns, source, sentence, position, length, sense);
        if (word) linked.add(word.id);
      }
      counts.annotated++;
      counts.grammarOmitted += grammar.length;
      if (counts.annotated % 500 === 0) await rows.flush(db);
    }
    await rows.flush(db);
    counts.words = linked.size;
  });
  return { manifest, counts };
}

async function main() {
  const { positionals: [output, ja, tatoeba, records], values } = parseArgs({
    allowPositionals: true, options: {
      distribution: { type: "string" }, input: { type: "string" },
      "original-ja-manifest": { type: "string", multiple: true }, "original-tatoeba-manifest": { type: "string" },
    },
  });
  const url = process.env.DATABASE_URL;
  if (!url || !output || !ja || !tatoeba || !records) {
    throw new Error("Set DATABASE_URL and pass OUTPUT JA_PACK TATOEBA_PACK ANNOTATIONS.jsonl[.gz]");
  }
  if (values["original-tatoeba-manifest"] && !values.input) {
    throw new Error("--original-tatoeba-manifest requires --input");
  }
  const input = await readFile(records);
  const readOriginal = async (path?: string) => path ? JSON.parse(await readFile(path, "utf8")) as PackManifest : undefined;
  const originalJa = await Promise.all((values["original-ja-manifest"] ?? []).map((path) => readOriginal(path)));
  await mkdir(dirname(output), { recursive: true });
  const { counts } = await writeAnnotationPack(url, output, ja, tatoeba,
    records.endsWith(".gz") ? gunzipSync(input) : input, values.distribution,
    values.input ? JSON.parse(await readFile(values.input, "utf8")) as AnalyzerInput : undefined,
    { ja: originalJa.filter((m): m is PackManifest => m !== undefined), tatoeba: await readOriginal(values["original-tatoeba-manifest"]) });
  console.log(JSON.stringify(counts, null, 2));
}

if (import.meta.main) await main();
