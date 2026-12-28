import { gunzipSync } from "node:zlib";
import { CopyRows, insertSource, type Db } from "@jargon/build";
import { decode } from "@msgpack/msgpack";
import { pins } from "./pins.ts";

// Word frequencies from wordfreq, by Robyn Speer. The build reads the Japanese
// list from the package's data files directly: no Python and no MeCab.
const tag = "v3.2";

export const wordfreq = {
  id: "wordfreq",
  name: "wordfreq",
  publisher: "Robyn Speer",
  project: "https://github.com/rspeer/wordfreq",
  // The data files last changed in v2.5 (2021-03-29) and are frozen.
  version: "3.2",
  filename: "large_ja.msgpack.gz",
  url: `https://raw.githubusercontent.com/rspeer/wordfreq/${tag}/wordfreq/data/large_ja.msgpack.gz`,
  sha256: "e6ab743b939c1802fc03791f1d58dee2861e822ceecdcdee3f0e05b863ef26d8",
  license: "CC-BY-SA-4.0",
  licenseUrl: `https://github.com/rspeer/wordfreq/blob/${tag}/NOTICE.md`,
  attribution:
    "Word frequencies from wordfreq by Robyn Speer (https://github.com/rspeer/wordfreq), under CC BY-SA 4.0, including data from OPUS OpenSubtitles 2018 (http://www.opensubtitles.org/). Speer, R. (2022). rspeer/wordfreq: v3.0 (v3.0.2). Zenodo. https://doi.org/10.5281/zenodo.7199437",
} as const;

/** Zipf frequency per word: log10 of occurrences per billion words. */
export type Frequencies = Map<string, number>;

// A wordfreq list is msgpack: a header `{format: "cB", version: 1}`, then one
// array of words per centibel bin. Words in bin `i` have frequency 10^(-i/100),
// so their Zipf value is 9 - i/100.
export function decodeWordfreq(gz: Buffer): Frequencies {
  const data = decode(gunzipSync(gz));
  if (!Array.isArray(data)) throw new Error("wordfreq: not a list");
  const [header, ...bins] = data as [unknown, ...unknown[]];
  const h = header as { format?: unknown; version?: unknown } | null;
  if (h?.format !== "cB" || h.version !== 1) throw new Error(`wordfreq: unknown header ${JSON.stringify(header)}`);
  const frequencies: Frequencies = new Map();
  bins.forEach((bin, i) => {
    if (!Array.isArray(bin)) throw new Error(`wordfreq: bin ${i} is not a list`);
    const zipf = Math.round((9 - i / 100) * 100) / 100;
    for (const word of bin) if (!frequencies.has(String(word))) frequencies.set(String(word), zipf);
  });
  return frequencies;
}

// wordfreq stores Japanese spellings NFKC-normalized and case-folded.
const wordfreqKey = (text: string) => text.normalize("NFKC").toLowerCase();

// JMdict tags that mark a spelling as rare, outdated or search-only.
const skipFormTags = ["sK", "rK", "oK"];
const skipReadingTags = ["sk", "rk", "ok"];

/** Counts from an ingest, for the build log. */
export interface WordfreqReport {
  lexemes: number;
  /** Lexemes that counted more than one spelling. */
  multiForm: number;
}

// Writes a `written_form_frequency` row in scheme `zipf` for each spelling a JMdict entry counts, with
// that spelling's own value: what wordfreq states. A lexeme's own value is a rule's, `shareWordfreq`'s, which divides
// a spelling several lexemes count among them.
//
// wordfreq counts surface strings, and a lexeme has several. Its value sums the frequencies of its spellings, so
// お客様 and お客さま add up. Spellings the source marks rare, outdated or search-only don't count: a rare spelling
// of one word is often the usual spelling of another. A kana spelling counts only when the lexeme has no kanji form
// that counts, or a sense that applies to that reading is usually written in kana (`uk`): kana alone is shared by
// many words. So の counts for the particle, whose kanji forms 乃 and 之 are search-only, and たべる doesn't count
// for 食べる. A kana spelling that doesn't count still gets a row with wordfreq's value, in scheme `spelling`, which no
// word's value sums: sentence analysis can use the full spelling frequency.
export async function ingestWordfreq(db: Db, frequencies: Frequencies): Promise<WordfreqReport> {
  const src = wordfreq.id;
  await insertSource(db, [
    src,
    wordfreq.name,
    wordfreq.publisher,
    wordfreq.version,
    wordfreq.project,
    `wordfreq ${tag} wordfreq/data/${wordfreq.filename}`,
    wordfreq.sha256,
    wordfreq.license,
    wordfreq.licenseUrl,
    wordfreq.attribution,
  ], { language: "ja", corpus: null });
  const quote = (codes: string[]) => codes.map((c) => `'${c}'`).join(", ");
  // Each lexeme's spellings, with `kana` set on a kana spelling (one that is
  // also the text of a reading of the lexeme) and `skip` on one marked rare,
  // outdated or search-only.
  //
  // The queries here run mid-build, before the indexes, and join sets rather than test a row at a time: a correlated
  // subquery's plan follows the tables' statistics, and once autovacuum has analyzed them it scans `reading` once per
  // written form.
  const spellings = await db.unsafe<{ lexeme_id: number; id: number; text: string; kana: boolean; skip: boolean }[]>(
    `WITH kana AS (
       SELECT DISTINCT lexeme_id, text FROM reading
     ), skip_form AS (
       SELECT DISTINCT written_form_id FROM written_form_tag WHERE tag IN (${quote(skipFormTags)})
     ), skip_reading AS (
       SELECT DISTINCT r.lexeme_id, r.text FROM reading r JOIN reading_tag t ON t.reading_id = r.id
       WHERE t.tag IN (${quote(skipReadingTags)})
     )
     SELECT f.lexeme_id, f.id, f.text, k.lexeme_id IS NOT NULL AS kana,
       (sf.written_form_id IS NOT NULL OR sr.lexeme_id IS NOT NULL) AS skip
     FROM written_form f JOIN lexeme l ON l.id = f.lexeme_id
       LEFT JOIN kana k ON k.lexeme_id = f.lexeme_id AND k.text = f.text
       LEFT JOIN skip_form sf ON sf.written_form_id = f.id
       LEFT JOIN skip_reading sr ON sr.lexeme_id = f.lexeme_id AND sr.text = f.text
     WHERE l.source_id = $1
     ORDER BY f.lexeme_id, f.position`,
    [pins.jmdict.id],
  );
  // Kana spellings a `uk` sense applies to: every reading of the lexeme, or
  // the ones the sense is restricted to. Keyed by lexeme ID and text.
  const usuallyKana = new Set(
    (
      await db<{ lexeme_id: number; text: string }[]>`
        WITH uk AS (
          SELECT s.id, s.lexeme_id FROM sense s JOIN sense_tag t ON t.sense_id = s.id AND t.kind = 'usage' AND t.tag = 'uk'
        )
        SELECT s.lexeme_id, r.text FROM uk s JOIN reading r ON r.lexeme_id = s.lexeme_id
        WHERE NOT EXISTS (SELECT 1 FROM sense_reading sr WHERE sr.sense_id = s.id)
        UNION
        SELECT s.lexeme_id, r.text FROM uk s JOIN sense_reading sr ON sr.sense_id = s.id JOIN reading r ON r.id = sr.reading_id AND r.lexeme_id = s.lexeme_id`
    ).map((r) => `${r.lexeme_id}\t${r.text}`),
  );
  const rows = new CopyRows();

  const report: WordfreqReport = { lexemes: 0, multiForm: 0 };
  type Spelling = { formId: number; text: string; kana: boolean; skip: boolean };
  const write = (lexemeId: number, forms: Spelling[]) => {
    // A kanji form that counts means the kana spellings are readings of it. One
    // marked rare, outdated or search-only doesn't: the word is written in kana.
    const hasKanji = forms.some((f) => !f.kana && !f.skip);
    // Two spellings can normalize to one key, as Ｔシャツ and Tシャツ do. Count it once.
    const seen = new Set<string>();
    const spellings = new Set<string>();
    for (const f of forms) {
      if (f.skip) continue;
      if (f.kana && hasKanji && !usuallyKana.has(`${lexemeId}\t${f.text}`)) {
        const key = wordfreqKey(f.text);
        const zipf = frequencies.get(key);
        if (zipf === undefined || spellings.has(key)) continue;
        spellings.add(key);
        rows.add("written_form_frequency", ["source_id", "written_form_id", "scheme", "key", "value"], src, f.formId, "spelling", key, zipf);
        continue;
      }
      const key = wordfreqKey(f.text);
      const zipf = frequencies.get(key);
      if (zipf === undefined || seen.has(key)) continue;
      seen.add(key);
      rows.add("written_form_frequency", ["source_id", "written_form_id", "scheme", "key", "value"], src, f.formId, "zipf", key, zipf);
    }
    if (seen.size === 0) return;
    report.lexemes++;
    if (seen.size > 1) report.multiForm++;
  };

  let current: number | undefined;
  let forms: Spelling[] = [];
  for (const row of spellings) {
    const lexemeId = row.lexeme_id;
    if (lexemeId !== current) {
      if (current !== undefined) write(current, forms);
      current = lexemeId;
      forms = [];
    }
    forms.push({ formId: row.id, text: row.text, kana: row.kana, skip: row.skip });
  }
  if (current !== undefined) write(current, forms);
  await rows.flush(db);
  return report;
}

const sharesPath = "languages/ja/src/dictionary/wordfreq.ts";
const wordfreqShares = {
  id: "wordfreq-shares",
  name: "Word frequency shares",
  publisher: "Jargon",
  url: `https://github.com/jargon-io/jargon/blob/main/${sharesPath}`,
  version: "2",
  license: "CC-BY-SA-4.0",
  licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  attribution:
    "Each word's frequency is Jargon's estimate (https://github.com/jargon-io/jargon), under CC BY-SA 4.0, from wordfreq's counts of its spellings. A shared spelling gives weight 10 to each entry marked common by JMdict or listed in JLPT and weight 1 to each other entry.",
} as const;

/** Counts from `shareWordfreq`, for the build log. */
export interface SharesReport {
  /** Lexemes given a value. */
  lexemes: number;
  /** Spellings two or more lexemes count. */
  shared: number;
  /** Lexemes that count a shared spelling. */
  sharing: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// Divide each spelling's count by the entries' JMdict and JLPT weights. Each entry gets the sum of its shares,
// with the spelling whose share is largest as its representative.
export async function shareWordfreq(db: Db): Promise<SharesReport> {
  const src = wordfreqShares;
  const report: SharesReport = { lexemes: 0, shared: 0, sharing: 0 };
  const spellings = await db<{ lexeme_id: number; written_form_id: number; key: string; value: number }[]>`
    SELECT f.lexeme_id, w.written_form_id, w.key, w.value FROM written_form_frequency w
    JOIN written_form f ON f.id = w.written_form_id
    WHERE w.source_id = ${wordfreq.id} AND w.scheme = 'zipf'
    ORDER BY w.key, f.lexeme_id`;
  if (spellings.length === 0) return report;
  const known = new Set((await db<{ lexeme_id: number }[]>`
    SELECT lexeme_id FROM lexeme_frequency WHERE source_id = 'jmdict' AND scheme = 'common'
    UNION ALL SELECT lexeme_id FROM lexeme_level WHERE source_id = 'jlpt-waller' AND scheme = 'jlpt'
  `).map(({ lexeme_id }) => lexeme_id));
  await insertSource(db, [
    src.id,
    src.name,
    src.publisher,
    src.version,
    src.url,
    sharesPath,
    "",
    src.license,
    src.licenseUrl,
    src.attribution,
  ], { language: "ja", corpus: null }, {
    kind: "rule",
    task: "word-frequencies",
    method: sharesPath,
    methodVersion: src.version,
    given: `${wordfreq.id}'s count of each spelling, the lexemes that count it, and each lexeme's JMdict common flag and JLPT level`,
  });

  const rows = new CopyRows();
  // Per lexeme: the sum of its shares, per billion words, and the spelling whose share is largest.
  const words = new Map<number, { total: number; best: { formId: number; perBillion: number } }>();
  const sharing = new Set<number>();
  for (let i = 0; i < spellings.length; ) {
    let end = i + 1;
    while (end < spellings.length && spellings[end]!.key === spellings[i]!.key) end++;
    const group = spellings.slice(i, end);
    i = end;
    if (group.length > 1) {
      report.shared++;
      for (const s of group) sharing.add(s.lexeme_id);
    }
    const count = 10 ** Number(group[0]!.value);
    const weights = group.map((s) => known.has(s.lexeme_id) ? 10 : 1);
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    group.forEach((s, j) => {
      const perBillion = count * (weights[j]! / totalWeight);
      rows.add("written_form_frequency", ["source_id", "written_form_id", "scheme", "key", "value"], src.id, s.written_form_id, "zipf", s.key, round2(Math.log10(perBillion)));
      const word = words.get(s.lexeme_id);
      if (!word) words.set(s.lexeme_id, { total: perBillion, best: { formId: s.written_form_id, perBillion } });
      else {
        word.total += perBillion;
        // On a tie, the earlier form: IDs follow the source's order.
        const better = perBillion > word.best.perBillion || (perBillion === word.best.perBillion && s.written_form_id < word.best.formId);
        if (better) word.best = { formId: s.written_form_id, perBillion };
      }
    });
  }
  for (const [lexemeId, { total, best }] of words) {
    rows.add("lexeme_frequency", ["source_id", "lexeme_id", "scheme", "value", "written_form_id"], src.id, lexemeId, "zipf", round2(Math.log10(total)), best.formId);
  }
  report.lexemes = words.size;
  report.sharing = sharing.size;
  await rows.flush(db);
  return report;
}
