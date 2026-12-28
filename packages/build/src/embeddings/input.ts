import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { connect } from "@jargon/db";
import { copyColumns, createDatasetSchema, ensureVector, packCopySuffix, readCopy, readPackManifest, type Db } from "@jargon/db/build";
import tatoebaExclusions from "./tatoeba-exclusions.json" with { type: "json" };

export interface EmbeddingText {
  id: number;
  text: string;
}

// Read pack-local IDs. The dataset loader remaps these through the exact dependency manifests.
const lexiconTables = {
  lexeme: [],
  written_form: ["id", "lexeme_id"],
  written_form_tag: ["written_form_id"],
  reading: ["id", "lexeme_id"],
  reading_tag: ["reading_id"],
  reading_form: ["written_form_id", "reading_id"],
  sense: ["id", "lexeme_id"],
  sense_tag: ["sense_id"],
  sense_form: ["sense_id"],
  sense_reading: ["sense_id"],
  gloss: ["sense_id"],
} as const;

async function stageInput(
  db: Db, directory: string, manifest: Awaited<ReturnType<typeof readPackManifest>>,
  tables: Readonly<Record<string, readonly string[]>>,
) {
  for (const [table, indexes] of Object.entries(tables)) {
    const staged = `embed_${table}`;
    await db.unsafe(`CREATE TEMP TABLE ${staged} ON COMMIT DROP AS TABLE ${table} WITH NO DATA`);
    const file = table + packCopySuffix;
    const digest = manifest.files[file];
    if (digest === undefined) continue;
    if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error(`Invalid digest for ${manifest.id}/${file}`);
    const columns = await copyColumns(db, table);
    await readCopy(db, staged, columns.map(({ sqlName }) => sqlName), join(directory, file), digest);
    const [count] = await db<{ count: number }[]>`SELECT count(*) FROM ${db(staged)}`;
    if (count?.count !== manifest.rowCounts[table]) throw new Error(`Row count differs for ${manifest.id}/${file}`);
    for (const key of indexes) await db.unsafe(`CREATE INDEX ON ${staged} (${key})`);
    await db.unsafe(`ANALYZE ${staged}`);
  }
}

function readSenses(db: Db) {
  // Headwords follow source order. Changing this recipe changes the keys of existing vectors.
  return db<EmbeddingText[]>`
    WITH heads AS MATERIALIZED (
      SELECT l.id AS lexeme_id, f.text AS form, (
        SELECT r.text FROM embed_reading r
        JOIN embed_reading_form rf ON rf.reading_id = r.id
        WHERE rf.written_form_id = f.id ORDER BY r.position, r.id LIMIT 1
      ) AS reading, (
        SELECT r.text FROM embed_sense s
        JOIN embed_sense_tag t ON t.sense_id = s.id AND t.kind = 'usage' AND t.tag = 'uk'
        JOIN embed_reading r ON r.lexeme_id = s.lexeme_id
        WHERE s.id = (SELECT id FROM embed_sense WHERE lexeme_id = l.id ORDER BY position, id LIMIT 1)
          AND (NOT EXISTS (SELECT FROM embed_sense_reading sr WHERE sr.sense_id = s.id)
            OR EXISTS (SELECT FROM embed_sense_reading sr WHERE sr.sense_id = s.id AND sr.reading_id = r.id))
          AND (NOT EXISTS (SELECT FROM embed_sense_form sf WHERE sf.sense_id = s.id)
            OR EXISTS (SELECT FROM embed_sense_form sf JOIN embed_reading_form rf ON rf.written_form_id = sf.written_form_id
                       WHERE sf.sense_id = s.id AND rf.reading_id = r.id))
          AND NOT EXISTS (SELECT FROM embed_reading_tag rt WHERE rt.reading_id = r.id AND rt.tag IN ('sk', 'rk', 'ok'))
        ORDER BY r.position, r.id LIMIT 1
      ) AS kana
      FROM embed_lexeme l
      LEFT JOIN embed_written_form f ON f.id = coalesce(
        (SELECT w.id FROM embed_written_form w WHERE w.lexeme_id = l.id
          AND NOT EXISTS (SELECT FROM embed_written_form_tag wt WHERE wt.written_form_id = w.id AND wt.tag IN ('sK', 'rK', 'oK'))
          AND NOT EXISTS (SELECT FROM embed_reading r JOIN embed_reading_tag rt ON rt.reading_id = r.id
                          WHERE r.lexeme_id = w.lexeme_id AND r.text = w.text AND rt.tag IN ('sk', 'rk', 'ok'))
          ORDER BY w.position, w.id LIMIT 1),
        (SELECT id FROM embed_written_form WHERE lexeme_id = l.id ORDER BY position, id LIMIT 1))
      WHERE l.kind = 'word'
    ), glosses AS (
      SELECT sense_id, string_agg(text, '; ' ORDER BY position, id) AS text
      FROM embed_gloss GROUP BY sense_id
    )
    SELECT s.id, coalesce(h.kana, h.form || CASE WHEN h.reading <> h.form THEN '【' || h.reading || '】' ELSE '' END)
      || ' ' || g.text AS text
    FROM embed_sense s JOIN heads h ON h.lexeme_id = s.lexeme_id JOIN glosses g ON g.sense_id = s.id
    WHERE h.kana IS NOT NULL OR h.form IS NOT NULL
    ORDER BY s.id`;
}

export async function readEmbeddingInputs(url: string, lexicon: string | undefined, corpus: string) {
  const [words, sentences] = await Promise.all([lexicon && readPackManifest(lexicon), readPackManifest(corpus)]);
  // An opt-in supplement can be empty after a snapshot review.
  if (words && (words.id === sentences.id || !words.files[`sense${packCopySuffix}`] || !sentences.files[`sentence${packCopySuffix}`])) {
    throw new Error("Expected distinct lexicon and sentence packs");
  }
  const db = connect(url);
  try {
    await ensureVector(db);
    return await db.begin(async (tx) => {
      const schema = `jargon_embed_${randomUUID().replaceAll("-", "")}`;
      await createDatasetSchema(tx, schema);
      if (lexicon && words) await stageInput(tx, lexicon, words, lexiconTables);
      await stageInput(tx, corpus, sentences, { sentence: [], sentence_hidden: ["sentence_id"] });
      const senseTexts = words ? await readSenses(tx) : [];
      // This snapshot predates its visibility metadata. Match exact source references for that version.
      const { source, version, refs } = tatoebaExclusions;
      const excluded = sentences.sources.some((entry) => entry.id === source && entry.version === version)
        ? refs.map(String)
        : [];
      const sentenceTexts = await tx<EmbeddingText[]>`
        SELECT s.id, s.text FROM embed_sentence s
        LEFT JOIN unnest(${excluded}::text[]) AS hidden(ref)
          ON s.source_id = ${source} AND s.source_ref = hidden.ref
        WHERE s.language = 'ja'
          AND hidden.ref IS NULL
          AND NOT EXISTS (SELECT FROM embed_sentence_hidden h WHERE h.sentence_id = s.id)
        ORDER BY s.id`;
      await tx`DROP SCHEMA ${tx(schema)} CASCADE`;
      return {
        senses: senseTexts, sentences: sentenceTexts,
        corpus: sentences,
        dependencies: (words ? [words, sentences] : [sentences]).map(({ id, contentHash }) => ({ id, contentHash })),
      };
    });
  } finally {
    await db.end();
  }
}
