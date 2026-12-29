// A published dataset lives in a `jargon_<id>` schema. The registry `public.jargon_dataset`
// lists published datasets and their versions so readers can choose a compatible dataset.
import { createHash } from "node:crypto";
import type { TransactionSql } from "postgres";
import { analyzeDataset, copy, insertSource, type Db } from "./dataset.ts";
import { characterRating, grammarRating, isKana, kanaUseRating, sentenceCuts, sentenceRating, wordRating, zipfOfLevels, type Level } from "./difficulty.ts";
import { listedGrammarExamples } from "./grammar-examples.ts";
import { KanjiRanks, countedSpellings, countedSpellingsSql, kanjiWords, kanjiWordsParams, kanjiWordsSql } from "./kanji-ranks.ts";
import { tables } from "./schema.ts";
import { searchText } from "./search.ts";
import { translationKey } from "./translations.ts";
import { finishVersion } from "./finish-version.ts";
import { schemaVersion } from "./versions.ts";
import { kanaSpellingScheme, spellingKey } from "./frequency.ts";

/** Number of recent datasets of this schema version to keep. */
export const datasetsKept = 2;

/** The schema a finished dataset lives in. */
export const datasetSchema = (id: string) => `jargon_${id}`;

// The ratings \`finishDataset\` adds, each row with the rule's \`source_id\`: with the kana uses' ratings and the cuts
// sentences' levels are cut at.
export const ratingTables = ["lexeme_rating", "grammar_point_rating", "kana_rating", "sentence_rating", "sentence_level"] as const;

/** The rule that rates words, grammar points and sentences: \`difficulty.ts\`, run by \`finishDataset\`. */
export const ratings = {
  id: "ratings",
  name: "Difficulty ratings",
  publisher: "Jargon",
  url: "https://github.com/jargon-io/jargon/blob/main/packages/db/src/difficulty.ts",
  license: "CC-BY-SA-4.0",
  licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  attribution:
    "Difficulty ratings are Jargon's (https://github.com/jargon-io/jargon), under CC BY-SA 4.0: from each word's frequency and level, each grammar point's level, and the words and grammar a sentence uses.",
} as const;

/**
 * Rows per source in every table with \`source_id\` but \`producer\`: the records, the vectors, and the ratings once
 * \`finishDataset\` has made them. A row's kind is its source's: joined to \`source\`, this counts each kind per table.
 */
export async function sourceRowCounts(db: Db): Promise<{ source_id: string; table_name: string; rows: number }[]> {
  const present = new Set(
    (await db<{ name: string }[]>`SELECT table_name AS name FROM information_schema.columns WHERE table_schema = current_schema() AND column_name = 'source_id'`).map(
      (r) => r.name,
    ),
  );
  // A source's \`producer\` row describes it, as its \`source\` row does: neither is a row it made.
  const counted = [...tables, ...ratingTables].filter((t) => present.has(t) && !t.startsWith("producer"));
  const rows = await db.unsafe<{ source_id: string; table_name: string; rows: number }[]>(
    counted.map((t) => `SELECT source_id, '${t}' AS table_name, count(*)::integer AS rows FROM ${t} GROUP BY source_id`).join(" UNION ALL ") +
      " ORDER BY source_id, table_name",
  );
  return rows.map((r) => ({ source_id: r.source_id, table_name: r.table_name, rows: Number(r.rows) }));
}

/** The schema a build writes to before it's finished and renamed. */
export const buildSchema = "jargon_build";

/**
 * A dataset's ID: the first 16 hex digits of the SHA-256 over the schema and finish versions and every table's
 * rows, in key order, as `COPY` writes them in binary. The same sources and code give the same ID on
 * every build, so a deploy that doesn't change the dataset finds it built. Run before `finishDataset`:
 * what it adds derives from these rows.
 */
export async function datasetId(db: Db, vectorIndexes: boolean): Promise<string> {
  const hash = createHash("sha256").update(`jargon schema ${schemaVersion} finish ${finishVersion()} vector indexes ${vectorIndexes}\n`);
  for (const table of tables) {
    const key = await db<{ name: string }[]>`
      SELECT a.attname AS name FROM pg_index i
      JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey::int2[])
      WHERE i.indrelid = ${table}::regclass AND i.indisprimary
      ORDER BY array_position(i.indkey::int2[], a.attnum)`;
    if (key.length === 0) throw new Error(`${table} has no primary key to order its rows by`);
    hash.update(`${table}\n`);
    const readable = await db.unsafe(`COPY (SELECT * FROM ${table} ORDER BY ${key.map((k) => k.name).join(", ")}) TO STDOUT (FORMAT binary)`).readable();
    for await (const chunk of readable) hash.update(chunk as Buffer);
  }
  return hash.digest("hex").slice(0, 16);
}

// Godan verbs end in a u-row kana, and their stem swaps it for the i-row one: 飲む, 飲み.
const godanEnding = `CASE right(w.text, 1)
  WHEN 'い' THEN 'う' WHEN 'き' THEN 'く' WHEN 'ぎ' THEN 'ぐ' WHEN 'し' THEN 'す' WHEN 'ち' THEN 'つ'
  WHEN 'に' THEN 'ぬ' WHEN 'び' THEN 'ぶ' WHEN 'み' THEN 'む' WHEN 'り' THEN 'る' END`;

const isVerb = (lexeme: string, kind: "v1" | "v5") =>
  `EXISTS (SELECT 1 FROM sense s JOIN sense_tag t ON t.sense_id = s.id AND t.kind = 'pos'
     WHERE s.lexeme_id = ${lexeme} AND t.tag LIKE '${kind}%')`;

// Each lexeme spelled like a verb's stem, and the verb. wordfreq counts surface tokens, so 飲み in
// 飲みます counts toward the noun 飲み. The stem is a godan verb's i-row form (飲む, 飲み) or an
// ichidan verb without る (食べる, 食べ). It matches the spelling that counted most for the lexeme,
// and only one with kanji: a kana stem is shared by too many words. The server's search reads it.
const stemVerb = [
  `CREATE UNLOGGED TABLE stem_verb (lexeme_id integer NOT NULL, verb_id integer NOT NULL, PRIMARY KEY (lexeme_id, verb_id))`,
  `INSERT INTO stem_verb
   SELECT zf.lexeme_id, v.lexeme_id FROM lexeme_frequency zf
   JOIN written_form w ON w.id = zf.written_form_id AND w.script = 'Jpan'
   JOIN written_form v ON v.lexeme_id <> w.lexeme_id
     AND v.text IN (w.text || 'る', left(w.text, length(w.text) - 1) || ${godanEnding})
   WHERE zf.scheme = 'zipf'
     AND NOT ${isVerb("zf.lexeme_id", "v1")} AND NOT ${isVerb("zf.lexeme_id", "v5")}
     AND ((v.text = w.text || 'る' AND ${isVerb("v.lexeme_id", "v1")})
       OR (v.text <> w.text || 'る' AND ${isVerb("v.lexeme_id", "v5")}))
   ON CONFLICT DO NOTHING`,
];

const chosenSenses = `FROM lexeme_sentence ls JOIN sense s ON s.lexeme_id = ls.lexeme_id
   JOIN sentence_sense ss ON ss.sentence_id = ls.sentence_id AND ss.sense_id = s.id`;
// Counts and sources for the deduplicated sentence lists, including the sources of their translations.
const summaries = [
  `CREATE UNLOGGED TABLE lexeme_sentence_summary AS
   WITH links AS (SELECT lexeme_id, sentence_id FROM lexeme_sentence), sources AS (
     SELECT l.lexeme_id, s.source_id FROM links l JOIN sentence s ON s.id = l.sentence_id
     UNION
     SELECT l.lexeme_id, s.source_id FROM links l JOIN translation t ON t.sentence_id = l.sentence_id JOIN sentence s ON s.id = t.translation_id
   )
   SELECT c.lexeme_id, c.sentences, o.source_ids FROM
     (SELECT lexeme_id, count(*)::integer AS sentences FROM links GROUP BY lexeme_id) c
     JOIN (SELECT lexeme_id, array_agg(source_id ORDER BY source_id) AS source_ids FROM sources GROUP BY lexeme_id) o USING (lexeme_id)`,
  `ALTER TABLE lexeme_sentence_summary ADD PRIMARY KEY (lexeme_id)`,
  `CREATE UNLOGGED TABLE grammar_point_match_summary AS
   SELECT m.grammar_point_id, count(DISTINCT s.text)::integer AS sentences,
          array_agg(DISTINCT m.source_id ORDER BY m.source_id) AS source_ids
   FROM grammar_point_match m JOIN sentence s ON s.id = m.sentence_id
   WHERE NOT EXISTS (SELECT 1 FROM sentence_hidden h WHERE h.sentence_id = m.sentence_id)
   GROUP BY m.grammar_point_id`,
  `ALTER TABLE grammar_point_match_summary ADD PRIMARY KEY (grammar_point_id)`,
  // Count each listed sentence once for every sense chosen in it, and once for its word.
  `CREATE UNLOGGED TABLE sense_sentence_summary AS
   SELECT ss.sense_id, count(DISTINCT ss.sentence_id)::integer AS sentences
   ${chosenSenses} GROUP BY ss.sense_id`,
  `ALTER TABLE sense_sentence_summary ADD PRIMARY KEY (sense_id)`,
  `CREATE UNLOGGED TABLE lexeme_sense_summary AS
   SELECT ls.lexeme_id, count(DISTINCT ss.sentence_id)::integer AS sentences, array_agg(DISTINCT ss.source_id ORDER BY ss.source_id) AS source_ids
   ${chosenSenses} GROUP BY ls.lexeme_id`,
  `ALTER TABLE lexeme_sense_summary ADD PRIMARY KEY (lexeme_id)`,
];

// Rank each counted spelling by common status, use, part of speech and level.
const spellingRanks = [
  `CREATE UNLOGGED TABLE spelling_rank AS
   WITH uses AS (
     SELECT lexeme_id, count(*) AS uses FROM sentence_token WHERE lexeme_id IS NOT NULL GROUP BY lexeme_id
   ), words AS (
     SELECT DISTINCT ON (lexeme_id) lexeme_id, value, written_form_id, source_id FROM lexeme_frequency
     WHERE scheme = 'zipf' AND written_form_id IS NOT NULL ORDER BY lexeme_id, value DESC, source_id
   ), preference AS (
     SELECT w.lexeme_id, l.language,
       EXISTS (SELECT 1 FROM lexeme_frequency m WHERE m.lexeme_id = w.lexeme_id AND m.scheme = 'common') AS common,
       coalesce(u.uses, 0) AS uses,
       EXISTS (SELECT 1 FROM sense s JOIN sense_tag t ON t.sense_id = s.id AND t.kind = 'pos'
               WHERE s.lexeme_id = w.lexeme_id AND t.tag IN ('prt', 'aux', 'aux-v', 'aux-adj', 'cop', 'conj')) AS function_word,
       (SELECT min(v.rank) FROM lexeme_level v WHERE v.lexeme_id = w.lexeme_id AND v.scheme = 'jlpt') AS level
     FROM words w JOIN lexeme l ON l.id = w.lexeme_id LEFT JOIN uses u USING (lexeme_id)
   ), spellings AS (
     SELECT p.*, s.key, s.value, w.value AS word_value, s.written_form_id = w.written_form_id AS counted
     FROM preference p JOIN words w USING (lexeme_id)
     JOIN written_form f ON f.lexeme_id = p.lexeme_id
     JOIN written_form_frequency s ON s.written_form_id = f.id AND s.scheme = 'zipf' AND s.source_id = w.source_id
   )
   SELECT lexeme_id, key, value,
     (row_number() OVER (PARTITION BY language, key ORDER BY common DESC, uses DESC, function_word DESC, level NULLS LAST, lexeme_id))::integer AS nth,
     counted,
     CASE WHEN counted THEN max(word_value) OVER (PARTITION BY language, key, counted) END AS zipf,
     CASE WHEN counted THEN (row_number() OVER (PARTITION BY language, key, counted
       ORDER BY common DESC, uses DESC, function_word DESC, level NULLS LAST, lexeme_id))::integer END AS counted_nth
   FROM spellings`,
  `ALTER TABLE spelling_rank ADD PRIMARY KEY (lexeme_id, key)`,
  `CREATE INDEX spelling_rank_counted ON spelling_rank (lexeme_id) WHERE counted`,
];

// Sort sentences by difficulty with unrated sentences last. Exclude hidden sentences and duplicate
// texts before deduplicating by the listed translation. Keep sentences with no listed translation.
// Store the rating, level and word count so a page can read one range of the key.
const deduplicated = (links: string, owner: string, copies: string) => `
   SELECT ${owner}, (row_number() OVER (PARTITION BY ${owner} ORDER BY rank NULLS LAST, sentence_id))::integer AS position, sentence_id,
     rating, level, coalesce(w.words, 0) AS words
   FROM (
     SELECT l.${owner}, l.sentence_id, r.rank, r.rating, r.level,
       row_number() OVER (
         PARTITION BY l.${owner}, k.key, CASE WHEN k.key IS NULL THEN l.sentence_id END
         ORDER BY r.rank NULLS LAST, l.sentence_id
       ) AS nth
     FROM (${links}) l
     LEFT JOIN sentence_rating r USING (sentence_id)
     LEFT JOIN sentence_hidden h USING (sentence_id)
     LEFT JOIN listed_translation k USING (sentence_id)
     LEFT JOIN ${copies} c ON c.${owner} = l.${owner} AND c.sentence_id = l.sentence_id
     WHERE h.sentence_id IS NULL AND c.sentence_id IS NULL
   ) d
   LEFT JOIN sentence_words w USING (sentence_id)
   WHERE nth = 1`;
// Find repeated texts per node using `sentence_twin` to limit the sort to duplicates.
// Keep the easiest sentence in the list, breaking ties by row ID. Each sentence retains its own provenance.
const laterCopies = (links: (where: string) => string, owner: string, table: string) => `
   CREATE TEMPORARY TABLE ${table} AS
   SELECT ${owner}, sentence_id FROM (
     SELECT l.${owner}, l.sentence_id, row_number() OVER (PARTITION BY l.${owner}, t.first ORDER BY r.rank NULLS LAST, l.sentence_id) AS nth
     FROM (${links("sentence_id IN (SELECT id FROM sentence_twin)")}) l JOIN sentence_twin t ON t.id = l.sentence_id
     LEFT JOIN sentence_rating r USING (sentence_id)
     WHERE NOT EXISTS (SELECT 1 FROM sentence_hidden h WHERE h.sentence_id = l.sentence_id)
   ) d
   WHERE nth > 1`;
// Keep non-punctuation token counts and groups of identical texts in temporary tables for the lists.
const sentenceFacts = [
  `CREATE TEMPORARY TABLE sentence_words AS
   SELECT sentence_id, (count(*) FILTER (WHERE pos IS NULL OR pos NOT LIKE '補助記号%'))::integer AS words FROM sentence_token GROUP BY sentence_id`,
  `CREATE TEMPORARY TABLE sentence_twin AS
   SELECT id, min(id) OVER (PARTITION BY text) AS first FROM sentence WHERE text IN (SELECT text FROM sentence GROUP BY text HAVING count(*) > 1)`,
  `ALTER TABLE sentence_twin ADD PRIMARY KEY (id)`,
];
const lexemeLinks = (where = "true") =>
  `SELECT lexeme_id, sentence_id FROM sentence_token WHERE lexeme_id IS NOT NULL AND ${where}
   UNION SELECT lexeme_id, sentence_id FROM sentence_span WHERE ${where}`;
const sentenceLists = [
  laterCopies(lexemeLinks, "lexeme_id", "lexeme_copy"),
  `CREATE UNLOGGED TABLE lexeme_sentence AS
   WITH tokens AS (SELECT sentence_id, position, lexeme_id,
     row_number() OVER (PARTITION BY sentence_id ORDER BY position) AS token_index
     FROM sentence_token WHERE sentence_id IN (SELECT sentence_id FROM sentence_span)
   ), spans AS (
     SELECT p.sentence_id, p.lexeme_id, t.token_index, p.length FROM sentence_span p JOIN tokens t USING (sentence_id, position)
   ), contained AS (SELECT u.lexeme_id, u.sentence_id, bool_and(p.lexeme_id IS NOT NULL) AS compound_only
     FROM (SELECT sentence_id, lexeme_id, token_index, 1 AS length FROM tokens WHERE lexeme_id IS NOT NULL
       UNION ALL SELECT sentence_id, lexeme_id, token_index, length FROM spans) u
     LEFT JOIN spans p ON p.sentence_id = u.sentence_id AND p.lexeme_id <> u.lexeme_id
       AND p.length > u.length AND p.token_index <= u.token_index AND p.token_index + p.length >= u.token_index + u.length
     GROUP BY u.lexeme_id, u.sentence_id)
   SELECT l.*, coalesce(c.compound_only, false) AS compound_only
   FROM (${deduplicated(lexemeLinks(), "lexeme_id", "lexeme_copy")}) l LEFT JOIN contained c USING (lexeme_id, sentence_id)`,
  `ALTER TABLE lexeme_sentence ADD PRIMARY KEY (lexeme_id, position)`,
  `CREATE UNLOGGED TABLE grammar_point_match_sentence AS ${listedGrammarExamples}`,
  `ALTER TABLE grammar_point_match_sentence ADD PRIMARY KEY (grammar_point_id, position)`,
  `CREATE INDEX grammar_point_match_sentence_id ON grammar_point_match_sentence (grammar_point_id, sentence_id)`,
  "DROP TABLE lexeme_copy",
];

// The kanji a sentence's page lists: each Han character in its text, once, that has a row in `character`.
const han = /\p{Script=Han}/gu;

/**
 * Each character's sentences, easiest first, as `lexeme_sentence` lists a lexeme's: the sentences whose page lists the
 * character among its kanji, so a character's page lists every sentence that links to it. A page reads a range of the
 * key. Run after `rate`, which ranks them.
 */
async function characterSentences(db: Db): Promise<void> {
  const characters = new Set((await db<{ codepoint: number }[]>`SELECT codepoint FROM character`).map((r) => Number(r.codepoint)));
  // A hidden sentence is in no character's list, as in no word's.
  const sentences = await db<{ id: number; text: string }[]>`
    SELECT id, text FROM sentence s WHERE NOT EXISTS (SELECT 1 FROM sentence_hidden h WHERE h.sentence_id = s.id)`;
  function* links() {
    for (const s of sentences) {
      for (const c of new Set(s.text.match(han) ?? [])) {
        const codepoint = c.codePointAt(0)!;
        if (characters.has(codepoint)) yield [codepoint, s.id] as const;
      }
    }
  }
  await db.unsafe("CREATE TEMPORARY TABLE character_sentence_link (codepoint integer NOT NULL, sentence_id integer NOT NULL)");
  await copy(db, "character_sentence_link", ["codepoint", "sentence_id"], links());
  // Collect each spelling and reading of the character as one `<surface>\t<reading>` line.
  await db.unsafe(
    `CREATE TEMPORARY TABLE character_sentence_kana AS
     SELECT l.codepoint, l.sentence_id, string_agg(DISTINCT t.surface || chr(9) || coalesce(t.reading, ''), chr(10) ORDER BY t.surface || chr(9) || coalesce(t.reading, '')) AS kana
     FROM character_sentence_link l JOIN sentence_token t ON t.sentence_id = l.sentence_id AND strpos(t.surface, chr(l.codepoint)) > 0
     GROUP BY l.codepoint, l.sentence_id`,
  );
  // `rating`, `level` and `words` as the other lists have them, and `kana`, each text once (`laterCopies`).
  await db.unsafe(laterCopies((where) => `SELECT codepoint, sentence_id FROM character_sentence_link WHERE ${where}`, "codepoint", "character_copy"));
  await db.unsafe(
    `CREATE UNLOGGED TABLE character_sentence AS
     SELECT l.codepoint, (row_number() OVER (PARTITION BY l.codepoint ORDER BY r.rank NULLS LAST, l.sentence_id))::integer AS position, l.sentence_id,
       r.rating, r.level, coalesce(w.words, 0) AS words, k.kana
     FROM character_sentence_link l LEFT JOIN sentence_rating r USING (sentence_id)
     LEFT JOIN sentence_words w USING (sentence_id) LEFT JOIN character_sentence_kana k USING (codepoint, sentence_id)
     WHERE NOT EXISTS (SELECT 1 FROM character_copy c WHERE c.codepoint = l.codepoint AND c.sentence_id = l.sentence_id)`,
  );
  await db.unsafe("DROP TABLE character_sentence_kana, character_copy");
  await db.unsafe("ALTER TABLE character_sentence ADD PRIMARY KEY (codepoint, position)");
  // How many, and the sources of the sentences and of their translations, as `lexeme_sentence_summary` holds a lexeme's.
  await db.unsafe(
    `CREATE UNLOGGED TABLE character_sentence_summary AS
     WITH sources AS (
       SELECT l.codepoint, s.source_id FROM character_sentence l JOIN sentence s ON s.id = l.sentence_id
       UNION
       SELECT l.codepoint, s.source_id FROM character_sentence l
       JOIN translation t ON t.sentence_id = l.sentence_id JOIN sentence s ON s.id = t.translation_id
     )
     SELECT c.codepoint, c.sentences, o.source_ids FROM
       (SELECT codepoint, count(*)::integer AS sentences FROM character_sentence GROUP BY codepoint) c
       JOIN (SELECT codepoint, array_agg(source_id ORDER BY source_id) AS source_ids FROM sources GROUP BY codepoint) o USING (codepoint)`,
  );
  await db.unsafe("ALTER TABLE character_sentence_summary ADD PRIMARY KEY (codepoint)");
  await db.unsafe("DROP TABLE character_sentence_link");
}

/**
 * Each listed sentence's listed translation as a key, in the temporary table `listed_translation`: the one a model
 * chose (`translation_choice`), or else the first in English, a human translation before a model's, then by row ID.
 */
async function listedTranslations(db: Db): Promise<void> {
  await db.unsafe("CREATE TEMPORARY TABLE listed_translation (sentence_id integer PRIMARY KEY, key text NOT NULL)");
  const rows: [number, string][] = [];
  const firsts = db<{ sentence_id: number; text: string }[]>`
    SELECT DISTINCT ON (t.sentence_id) t.sentence_id, s.text
    FROM translation t JOIN sentence s ON s.id = t.translation_id JOIN source src ON src.id = s.source_id
    LEFT JOIN translation_choice c ON c.sentence_id = t.sentence_id AND c.translation_id = t.translation_id
    WHERE NOT EXISTS (SELECT 1 FROM sentence_hidden h WHERE h.sentence_id = t.translation_id) AND t.sentence_id IN (
      SELECT sentence_id FROM sentence_token WHERE lexeme_id IS NOT NULL
    )
    ORDER BY t.sentence_id, c.translation_id IS NULL, s.language <> 'en', src.kind = 'model', s.id`.cursor(10000);
  for await (const batch of firsts) for (const r of batch) rows.push([r.sentence_id, translationKey(r.text)]);
  await copy(db, "listed_translation", ["sentence_id", "key"], rows);
}

// Rate lexemes by frequency and level, grammar points by level, and sentences by linked tokens.
async function rate(db: Db): Promise<void> {
  const r = ratings;
  await insertSource(db, [r.id, r.name, r.publisher, String(finishVersion()), r.url, "packages/db/src/difficulty.ts", "", r.license, r.licenseUrl, r.attribution], { language: null, corpus: null }, {
    kind: "rule",
    task: "difficulty-ratings",
    method: "packages/db/src/difficulty.ts, run by finishDataset in packages/db/src/finish.ts",
    methodVersion: String(finishVersion()),
    given: "a lexeme's Zipf frequency and levels, a grammar point's levels, and a sentence's linked words, matched grammar points and name kanji",
  });
  const levels = (rows: { scheme: string; rank: number }[] | null): Level[] => (rows ?? []).map((l) => ({ scheme: l.scheme, rank: Number(l.rank) }));
  const lexemes = await db<{ id: number; zipf: number | null; levels: { scheme: string; rank: number }[] | null }[]>`
    SELECT l.id,
      (SELECT max(f.value) FROM lexeme_frequency f WHERE f.lexeme_id = l.id AND f.scheme = 'zipf' AND f.written_form_id IS NOT NULL) AS zipf,
      (SELECT json_agg(json_build_object('scheme', v.scheme, 'rank', v.rank)) FROM lexeme_level v WHERE v.lexeme_id = l.id) AS levels
    FROM lexeme l`;
  await db.unsafe("CREATE UNLOGGED TABLE lexeme_rating (lexeme_id integer PRIMARY KEY, source_id text COLLATE \"C\" NOT NULL, rating real NOT NULL)");
  await copy(
    db,
    "lexeme_rating",
    ["lexeme_id", "source_id", "rating"],
    lexemes.map((l) => [l.id, r.id, wordRating(l.zipf ?? undefined, levels(l.levels))]),
  );
  const unknown = lexemes.filter((l) => l.zipf === null && zipfOfLevels(levels(l.levels)) === undefined).map((l) => l.id);
  await db.unsafe(rateByParts, [unknown]);

  const points = await db<{ id: number; levels: { scheme: string; rank: number }[] | null }[]>`
    SELECT p.id, (SELECT json_agg(json_build_object('scheme', v.scheme, 'rank', v.rank)) FROM grammar_point_level v WHERE v.grammar_point_id = p.id) AS levels
    FROM grammar_point p`;
  await db.unsafe("CREATE UNLOGGED TABLE grammar_point_rating (grammar_point_id integer PRIMARY KEY, source_id text COLLATE \"C\" NOT NULL, rating real NOT NULL)");
  await copy(
    db,
    "grammar_point_rating",
    ["grammar_point_id", "source_id", "rating"],
    points.flatMap((p) => {
      const rating = grammarRating(levels(p.levels));
      return rating === undefined ? [] : [[p.id, r.id, rating]];
    }),
  );

  await db.unsafe(
    `CREATE UNLOGGED TABLE sentence_rating (sentence_id integer PRIMARY KEY, source_id text COLLATE "C" NOT NULL, rating real NOT NULL, words integer NOT NULL,
       grammar_points integer NOT NULL, rank integer, level smallint)`,
  );
  // Each language's kanji ranks, from the lexeme ratings just made, for the languages whose sentences link a name.
  const languages = await db<{ language: string }[]>`
    SELECT DISTINCT x.language FROM lexeme x WHERE x.kind = 'name'
     AND (EXISTS (SELECT 1 FROM sentence_token t WHERE t.lexeme_id = x.id)
       OR EXISTS (SELECT 1 FROM sentence_span p WHERE p.lexeme_id = x.id))`;
  const ranks = new Map<string, KanjiRanks>();
  for (const { language } of languages) {
    const [spellings, words] = await Promise.all([db.unsafe(countedSpellingsSql, [language]), db.unsafe(kanjiWordsSql, kanjiWordsParams(language))]);
    ranks.set(language, new KanjiRanks(countedSpellings(spellings), kanjiWords(words)));
  }
  // The ratings of the uses written in kana, by word and text, where the spelling's count rates the use lower.
  const kanaUses = await db.unsafe<{ lexeme_id: number; text: string; rating: number }[]>(
    `SELECT DISTINCT u.lexeme_id, u.text, r.rating FROM (${wordUses}) u JOIN lexeme w ON w.id = u.lexeme_id AND w.kind = 'word'
     JOIN lexeme_rating r ON r.lexeme_id = u.lexeme_id WHERE u.text ~ '^[ぁ-ヿ]+$'`,
  );
  const kanaForms = await db.unsafe<{ lexeme_id: number; text: string; language: string }[]>(
    `SELECT f.lexeme_id, f.text, l.language FROM written_form f JOIN lexeme l ON l.id = f.lexeme_id
     WHERE f.lexeme_id = ANY($1::int[]) ORDER BY f.lexeme_id, f.position`,
    [[...new Set(kanaUses.map((u) => u.lexeme_id))]],
  );
  // A kana use rates by the observed spelling count. A lexeme rates by its own share of that count.
  const spellingCounts = new Map(
    (
      await db<{ language: string; key: string; zipf: number }[]>`
        SELECT l.language, f.key, max(f.value) AS zipf FROM written_form_frequency f
        JOIN source s ON s.id = f.source_id AND s.kind = 'source'
        JOIN written_form w ON w.id = f.written_form_id JOIN lexeme l ON l.id = w.lexeme_id
        WHERE f.scheme IN ('zipf', ${kanaSpellingScheme}) GROUP BY l.language, f.key`
    ).map((c) => [JSON.stringify([c.language, c.key]), Number(c.zipf)]),
  );
  const spellingsOf = new Map<number, { text: string; zipf?: number }[]>();
  for (const f of kanaForms) {
    if (!isKana(f.text)) continue;
    const zipf = spellingCounts.get(JSON.stringify([f.language, spellingKey(f.text)]));
    const list = spellingsOf.get(f.lexeme_id) ?? [];
    list.push({ text: f.text, ...(zipf === undefined ? {} : { zipf }) });
    spellingsOf.set(f.lexeme_id, list);
  }
  await db.unsafe(`CREATE UNLOGGED TABLE kana_rating (lexeme_id integer NOT NULL, text text COLLATE "C" NOT NULL, source_id text COLLATE "C" NOT NULL,
    rating real NOT NULL, PRIMARY KEY (lexeme_id, text))`);
  await copy(
    db,
    "kana_rating",
    ["lexeme_id", "text", "source_id", "rating"],
    kanaUses.flatMap((u) => {
      const rating = kanaUseRating(u.text, spellingsOf.get(u.lexeme_id) ?? []);
      return rating === undefined || rating >= Number(u.rating) ? [] : [[u.lexeme_id, u.text, r.id, rating]];
    }),
  );

  const rows: [number, string, number, number, number][] = [];
  // Each word at its hardest use, each rated grammar point once, and the text of links in sentences that name something.
  const items = db<{ sentence_id: number; language: string; words: number[] | null; grammar: number[] | null; word_text: string | null; name_text: string | null }[]>`
    WITH words AS (
      SELECT sentence_id, array_agg(rating) AS ratings FROM (
        SELECT sentence_id, lexeme_id, max(rating) AS rating FROM (${db.unsafe(wordUseRatings)}) u GROUP BY sentence_id, lexeme_id
      ) l GROUP BY sentence_id
    ), grammar AS (
      SELECT m.sentence_id, array_agg(r.rating) AS ratings
      FROM (SELECT DISTINCT grammar_point_id, sentence_id FROM grammar_point_match) m
      JOIN grammar_point_rating r USING (grammar_point_id) GROUP BY m.sentence_id
    ), named AS (
      SELECT t.sentence_id FROM sentence_token t JOIN lexeme x ON x.id = t.lexeme_id AND x.kind = 'name'
      UNION SELECT p.sentence_id FROM sentence_span p JOIN lexeme x ON x.id = p.lexeme_id AND x.kind = 'name'
    ), texts AS (
      SELECT l.sentence_id,
        string_agg(l.surface, '') FILTER (WHERE x.kind = 'word') AS word_text,
        string_agg(l.surface, '') FILTER (WHERE x.kind = 'name') AS name_text
      FROM (
        SELECT t.sentence_id, t.lexeme_id, t.surface FROM named n JOIN sentence_token t USING (sentence_id) WHERE t.lexeme_id IS NOT NULL
        UNION ALL
        SELECT p.sentence_id, p.lexeme_id, t.surface FROM named n JOIN sentence_span p USING (sentence_id)
        CROSS JOIN LATERAL (${db.unsafe(spanTokens)}) t
      ) l JOIN lexeme x ON x.id = l.lexeme_id GROUP BY l.sentence_id
    )
    SELECT sentence_id, s.language, w.ratings AS words, g.ratings AS grammar, x.word_text, x.name_text
    FROM words w FULL JOIN grammar g USING (sentence_id) FULL JOIN texts x USING (sentence_id)
    JOIN sentence s ON s.id = sentence_id`.cursor(10000);
  for await (const batch of items) {
    for (const s of batch) {
      const words = s.words ?? [];
      const grammar = s.grammar ?? [];
      const names = nameKanjiRatings(s.name_text ?? "", s.word_text ?? "", ranks.get(s.language));
      const rating = sentenceRating([...words, ...grammar, ...names]);
      if (rating !== undefined) rows.push([s.sentence_id, r.id, rating, words.length, grammar.length]);
    }
  }
  await copy(db, "sentence_rating", ["sentence_id", "source_id", "rating", "words", "grammar_points"], rows);
  await db.unsafe(
    `CREATE UNLOGGED TABLE sentence_level (language text COLLATE "C" NOT NULL, level smallint NOT NULL, source_id text COLLATE "C" NOT NULL, rating real NOT NULL,
       PRIMARY KEY (language, level))`,
  );
  const rated = await db<{ language: string }[]>`SELECT DISTINCT s.language FROM sentence_rating r JOIN sentence s ON s.id = r.sentence_id ORDER BY 1`;
  await copy(
    db,
    "sentence_level",
    ["language", "level", "source_id", "rating"],
    rated.flatMap(({ language }) => sentenceCuts.map((cut, i) => [language, i + 2, r.id, cut])),
  );
  await db.unsafe(
    `UPDATE sentence_rating r SET rank = o.rank, level = o.level FROM (
       SELECT r.sentence_id, rank() OVER (PARTITION BY s.language ORDER BY r.rating) AS rank,
         1 + (SELECT count(*) FROM sentence_level c WHERE c.language = s.language AND r.rating >= c.rating) AS level
       FROM sentence_rating r JOIN sentence s ON s.id = r.sentence_id) o
     WHERE o.sentence_id = r.sentence_id`,
  );
  await db.unsafe("ALTER TABLE sentence_rating ALTER COLUMN rank SET NOT NULL, ALTER COLUMN level SET NOT NULL");
}

// A span's length counts its tokens, even when their stored positions have gaps.
const spanTokens = `SELECT t.surface, t.position, t.lexeme_id FROM sentence_token t
  WHERE t.sentence_id = p.sentence_id AND t.position >= p.position ORDER BY t.position LIMIT p.length`;

// An expression with no frequency or level of its own ($1) is as hard as its hardest word, in the easiest sentence that
// spells it out. Without this, one made of common words would rate as rare.
const rateByParts = `UPDATE lexeme_rating r SET rating = least(r.rating, e.rating) FROM (
    SELECT lexeme_id, min(hardest) AS rating FROM (
      SELECT p.lexeme_id, max(w.rating) AS hardest FROM sentence_span p CROSS JOIN LATERAL (${spanTokens}) t
      JOIN lexeme_rating w ON w.lexeme_id = t.lexeme_id
      WHERE p.lexeme_id = ANY($1::int[]) AND p.length > 1 GROUP BY p.lexeme_id, p.sentence_id, p.position, p.length
    ) spelled GROUP BY lexeme_id
  ) e WHERE e.lexeme_id = r.lexeme_id`;

const wordUses = `SELECT sentence_id, position, 1 AS length, lexeme_id, surface AS text
  FROM sentence_token WHERE lexeme_id IS NOT NULL
  UNION ALL
  SELECT p.sentence_id, p.position, p.length, p.lexeme_id, string_agg(t.surface, '' ORDER BY t.position)
  FROM sentence_span p CROSS JOIN LATERAL (${spanTokens}) t
  GROUP BY p.sentence_id, p.position, p.length, p.lexeme_id`;

/**
 * Each use of a word in a rated dataset (`kind` `word`, not a name), with its text and its rating: its word's, or for a
 * use in kana its spelling's where that's lower (`kana_rating`). A sentence's rating counts these.
 */
export const wordUseRatings = `SELECT u.sentence_id, u.position, u.length, u.lexeme_id, u.text, least(r.rating, k.rating) AS rating
  FROM (${wordUses}) u JOIN lexeme w ON w.id = u.lexeme_id AND w.kind = 'word' JOIN lexeme_rating r ON r.lexeme_id = u.lexeme_id
  LEFT JOIN kana_rating k ON k.lexeme_id = u.lexeme_id AND k.text = u.text`;

/**
 * The ratings a sentence's names add: each kanji in `nameText`, the text of its links to names, that `wordText`, the
 * text of its links to words, doesn't hold, once, at the rating its rank among the language's kanji gives it.
 */
export function nameKanjiRatings(nameText: string, wordText: string, ranks: KanjiRanks | undefined): number[] {
  if (!ranks) return [];
  const known = new Set(wordText);
  return [...new Set(nameText)].flatMap((ch) => {
    const rating = known.has(ch) ? undefined : characterRating(ranks.place(ch)?.rank);
    return rating === undefined ? [] : [rating];
  });
}

/** How `finishDataset` builds the indexes. */
export interface FinishOptions {
  /** Memory for the index builds, as Postgres writes it: `1GB` by default. The HNSW build is slow below the graph's size. */
  maintenanceWorkMem?: string;
  /**
   * Parallel workers for the index builds: none by default. A parallel HNSW build keeps its graph in
   * Postgres's `/dev/shm`, a little more than `maintenanceWorkMem`: 2 GB of memory needs 3 GB there.
   * A container's is 64 MB unless it's given more. The build fails when it fills.
   */
  workers?: number;
  /**
   * Whether to build the HNSW indexes: true by default. False leaves search by meaning to scan every
   * vector, slowly, and saves most of a load's time. For a database that's checked and thrown away.
   */
  vectorIndexes?: boolean;
  log?: (line: string) => void;
}

/**
 * Adds what the server reads beside the records: each gloss's search text and its `tsvector`, the
 * common flag on the senses' vectors, `stem_verb`, the ratings and their rule's source, each list of sentences in their
 * order, the sentence summaries, `spelling_rank`, the rows each source made (`source_row_count`) and the indexes, HNSW
 * included. Run once, after `datasetId`. Returns the seconds each step took.
 */
export async function finishDataset(db: TransactionSql, options: Pick<FinishOptions, "log" | "vectorIndexes">): Promise<Record<string, number>> {
  const { log = () => {} } = options;
  const timings: Record<string, number> = {};
  const step = async (name: string, run: () => Promise<void>) => {
    const start = performance.now();
    await run();
    timings[name] = Math.round((performance.now() - start) / 100) / 10;
    log(`finish: ${name} ${timings[name]} s`);
  };
  // The sentence lists and ratings sort and hash token links. Set work_mem for this finishing transaction.
  await db.unsafe("SET LOCAL work_mem = '512MB'");

  // The foreign keys check a span's start and referenced IDs. Check their relationships across rows.
  const [invalid] = await db`
    SELECT 'sense does not belong to its linked part' AS problem, p.written_form_id, p.position
    FROM form_sense f JOIN form_part p USING (written_form_id, position, length)
    JOIN sense s ON s.id = f.sense_id WHERE p.part_lexeme_id IS DISTINCT FROM s.lexeme_id
    UNION ALL
    SELECT 'part links to its own word', p.written_form_id, p.position
    FROM form_part p JOIN written_form f ON f.id = p.written_form_id WHERE p.part_lexeme_id = f.lexeme_id
    UNION ALL
    SELECT 'span ends beyond its tokens', p.written_form_id, p.position
    FROM (
      SELECT written_form_id, position, length FROM form_part
      UNION ALL SELECT written_form_id, position, length FROM form_grammar_match
    ) p WHERE p.length > 1 AND NOT EXISTS (
      SELECT 1 FROM form_token t WHERE t.written_form_id = p.written_form_id AND t.position = p.position + p.length - 1
    )
    LIMIT 1`;
  if (invalid) throw new Error(`Form ${invalid.written_form_id} at token ${invalid.position}: ${invalid.problem}`);

  await step("search", async () => {
    // The text full-text search indexes: see `searchText`.
    const glosses = await db<{ id: number; text: string }[]>`SELECT id, text FROM gloss`;
    await db.unsafe("CREATE TEMPORARY TABLE gloss_search (id integer PRIMARY KEY, search text NOT NULL)");
    await copy(db, "gloss_search", ["id", "search"], glosses.map((g) => [g.id, searchText(g.text)]));
    await db.unsafe("ALTER TABLE gloss ADD COLUMN search text");
    await db.unsafe("UPDATE gloss g SET search = s.search FROM gloss_search s WHERE s.id = g.id");
    await db.unsafe("DROP TABLE gloss_search");
    // Adding the stored column rewrites the table, which leaves out the rows the update replaced.
    await db.unsafe(
      `ALTER TABLE gloss ALTER COLUMN search SET NOT NULL,
         ADD COLUMN tsv tsvector GENERATED ALWAYS AS (to_tsvector('simple', search)) STORED`,
    );
  });

  await step("ratings", async () => {
    await rate(db);
    await listedTranslations(db);
    for (const statement of sentenceFacts) await db.unsafe(statement);
    // Tokens stored in sentence order can make ANALYZE underestimate distinct sentence IDs.
    // After the hidden-sentence anti-join, that estimate can make a repeated scan of lexeme_copy look cheap.
    const [planner] = await db<{ enable_nestloop: string }[]>`SHOW enable_nestloop`;
    await db.unsafe("SET LOCAL enable_nestloop = off");
    for (const statement of sentenceLists) await db.unsafe(statement);
    await db`SELECT set_config('enable_nestloop', ${planner!.enable_nestloop}, true)`;
    await characterSentences(db);
    await db.unsafe("DROP TABLE listed_translation, sentence_words, sentence_twin");
  });

  await step("indexes", async () => {
    // Mark senses of common and leveled words for search ranking.
    await db.unsafe("ALTER TABLE sense_vector ADD COLUMN common boolean NOT NULL DEFAULT false");
    await db.unsafe(
      `UPDATE sense_vector v SET common = true FROM sense s
       WHERE s.id = v.sense_id
         AND (EXISTS (SELECT 1 FROM lexeme_frequency f WHERE f.lexeme_id = s.lexeme_id AND f.scheme = 'common')
           OR EXISTS (SELECT 1 FROM lexeme_level l WHERE l.lexeme_id = s.lexeme_id))`,
    );
    await db.unsafe("CREATE INDEX gloss_tsv ON gloss USING gin (tsv)");
    for (const statement of [...stemVerb, ...summaries, ...spellingRanks]) await db.unsafe(statement);
    // What each source made, per table: the sources page lists it.
    await db.unsafe(
      `CREATE UNLOGGED TABLE source_row_count (source_id text COLLATE "C" NOT NULL, table_name text COLLATE "C" NOT NULL, rows integer NOT NULL,
         PRIMARY KEY (source_id, table_name))`,
    );
    await copy(db, "source_row_count", ["source_id", "table_name", "rows"], (await sourceRowCounts(db)).map((c) => [c.source_id, c.table_name, c.rows]));
  });

  // Use a denser HNSW graph for higher recall on senses. Sentence searches use the default graph.
  if (options.vectorIndexes !== false) {
    await step("hnsw", async () => {
      await db.unsafe(
        "CREATE INDEX sense_vector_hnsw ON sense_vector USING hnsw (embedding halfvec_cosine_ops) WITH (m = 32, ef_construction = 200)",
      );
      await db.unsafe("CREATE INDEX sentence_vector_hnsw ON sentence_vector USING hnsw (embedding halfvec_cosine_ops)");
    });
  }
  await step("analyze", async () => {
    await analyzeDataset(db);
  });
  return timings;
}

/** What `publishDataset` did. */
export interface Published {
  id: string;
  schema: string;
  /** False when the dataset was already registered. */
  added: boolean;
}

/** Whether the database has the published dataset within the current load transaction. */
export async function hasDataset(db: TransactionSql, id: string): Promise<boolean> {
  const [registry] = await db`SELECT to_regclass('public.jargon_dataset') AS name`;
  if (registry?.name == null) return false;
  const [found] = await db`SELECT 1 FROM public.jargon_dataset WHERE id = ${id}`;
  return Boolean(found);
}

/** Registers the finished schema in the same transaction as the load. */
export async function publishDataset(db: TransactionSql, id: string): Promise<Published> {
  const schema = datasetSchema(id);
  await db.unsafe(
    `CREATE UNLOGGED TABLE IF NOT EXISTS public.jargon_dataset (
       id text PRIMARY KEY, schema_version text NOT NULL, seeded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
       finish_version text NOT NULL)`,
  );
  await db`DROP SCHEMA IF EXISTS ${db(schema)} CASCADE`;
  await db`ALTER SCHEMA ${db(buildSchema)} RENAME TO ${db(schema)}`;
  await db`INSERT INTO public.jargon_dataset (id, schema_version, finish_version, seeded_at)
    VALUES (${id}, ${schemaVersion}, ${finishVersion()}, clock_timestamp())`;
  return { id, schema, added: true };
}

/** Removes older datasets of this schema version and schemas with no registry entry. */
export async function pruneDatasets(db: TransactionSql, keep: number, loadedId: string): Promise<void> {
  const old = await db<{ id: string }[]>`
    SELECT id FROM (
      SELECT id FROM public.jargon_dataset WHERE schema_version = ${schemaVersion}
      ORDER BY seeded_at DESC, id OFFSET ${keep}
    ) expired WHERE id <> ${loadedId}`;
  for (const { id: other } of old) {
    await db`DROP SCHEMA IF EXISTS ${db(datasetSchema(other))} CASCADE`;
    await db`DELETE FROM public.jargon_dataset WHERE id = ${other}`;
  }
  const orphans = await db<{ name: string }[]>`
    SELECT nspname AS name FROM pg_namespace n
    WHERE nspname ~ '^jargon_[0-9a-f]{16}$'
      AND NOT EXISTS (SELECT 1 FROM public.jargon_dataset d WHERE n.nspname = 'jargon_' || d.id)`;
  for (const { name } of orphans) await db`DROP SCHEMA ${db(name)} CASCADE`;
}
