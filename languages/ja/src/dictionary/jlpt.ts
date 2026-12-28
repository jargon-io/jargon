import { createHash } from "node:crypto";
import { CopyRows, insertSource, type Db, type SourcePin } from "@jargon/build";
import { pins } from "./pins.ts";

// JLPT vocabulary levels: Jonathan Waller's lists, with each word mapped to a
// JMdict entry by yomitan-jlpt-vocab. The build pins one commit and fetches
// the five CSV files in its `original_data/`, each by its SHA-256.
const commit = "b062d4e38c4bdd0950ae1d4ec55f04b176182e03";

export const jlpt = {
  id: "jlpt-waller",
  name: "JLPT vocabulary lists (unofficial)",
  publisher: "Jonathan Waller; JMdict mapping by Stephen Kraus",
  url: "https://github.com/stephenmk/yomitan-jlpt-vocab",
  // The commit after release 2025.08.01.0, which fixes the entry for なる (N5).
  version: "2025.08.01.0+b062d4e",
  license: "CC-BY-SA-4.0",
  licenseUrl: `https://github.com/stephenmk/yomitan-jlpt-vocab/blob/${commit}/LICENSE.txt`,
  attribution:
    "JLPT vocabulary levels from Jonathan Waller's JLPT Resources (http://www.tanos.co.uk/jlpt/), under Creative Commons BY. Mapped to JMdict entries by Stephen Kraus in yomitan-jlpt-vocab (https://github.com/stephenmk/yomitan-jlpt-vocab), under CC BY-SA 4.0. The JLPT has published no vocabulary lists since its 2010 revision: these levels are estimates.",
  // Easiest first. `rank` in `lexeme_level` is the position here, from 1.
  files: [
    { level: "N5", sha256: "07dc6f197b51cc076c65c3c9f23218d10c2b67f76545f5c1c4d9e3750495533a" },
    { level: "N4", sha256: "a14dcc7fdc02259b22331a486c6ff66df74c16472c8aeb5a0ebe7e5fa8ee8eb4" },
    { level: "N3", sha256: "bd4d68c59cfee861351e1bdf9d99818e434392201eabbed4d3657225fe53a3ac" },
    { level: "N2", sha256: "42a4413326e857d701dc9659b2711637ab612304a339fe0d09f4f0f042d3a214" },
    { level: "N1", sha256: "7a58f0584e9ec2b0299ccb9b109f3bd03e08b90d129a714307c0a1cb72f07b32" },
  ].map((f) => ({
    ...f,
    filename: `${f.level.toLowerCase()}.csv`,
    url: `https://raw.githubusercontent.com/stephenmk/yomitan-jlpt-vocab/${commit}/original_data/${f.level.toLowerCase()}.csv`,
  } satisfies SourcePin & { level: string })),
} as const;

/** One level's CSV, as fetched. */
export interface JlptList {
  level: string;
  csv: string;
}

/** Counts from an ingest, for the build log. */
export interface JlptReport {
  rows: number;
  /** List rows without a JMdict ID: single kanji, which aren't vocabulary. */
  noEntry: number;
  /** JMdict IDs the dataset has no lexeme for. */
  missing: number;
  /** Rows that repeat a lexeme from an easier list. Each lexeme keeps the easiest level. */
  multiLevel: number;
}

// RFC 4180 rows: fields split on commas, double quotes around a field that
// holds a comma, quote or newline, and "" for a quote inside one.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (quoted) throw new Error("CSV: unterminated quote");
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

// The hash recorded in `source.sha256` for a source of several files: the
// SHA-256 of their `sha256sum` listing, in the order of `jlpt.files`.
function listingSha256(files: readonly SourcePin[]): string {
  const listing = files.map((f) => `${f.sha256}  ${f.filename}\n`).join("");
  return createHash("sha256").update(listing).digest("hex");
}

// Writes one `lexeme_level` row per JMdict lexeme on a list, in scheme `jlpt`.
// Lists come easiest first; a lexeme on two lists keeps the first.
export async function ingestJlpt(db: Db, lists: readonly JlptList[]): Promise<JlptReport> {
  const src = jlpt.id;
  await insertSource(db, [
    src,
    jlpt.name,
    jlpt.publisher,
    jlpt.version,
    jlpt.url,
    `yomitan-jlpt-vocab ${commit.slice(0, 7)} original_data/${jlpt.files.map((f) => f.filename).join(", ")}`,
    listingSha256(jlpt.files),
    jlpt.license,
    jlpt.licenseUrl,
    jlpt.attribution,
  ], { language: "ja", corpus: null });
  const lexemes = new Map(
    (await db<{ id: number; source_ref: string }[]>`SELECT id, source_ref FROM lexeme WHERE source_id = ${pins.jmdict.id}`).map((r) => [
      r.source_ref,
      r.id,
    ]),
  );
  const out = new CopyRows();

  const report: JlptReport = { rows: 0, noEntry: 0, missing: 0, multiLevel: 0 };
  const levelOf = new Map<number, number>();
  for (const [i, file] of jlpt.files.entries()) {
    const list = lists.find(({ level }) => level === file.level);
    if (!list) continue;
    const rank = i + 1;
    const [header, ...rows] = parseCsv(list.csv);
    const column = header?.indexOf("jmdict_seq") ?? -1;
    if (column < 0) throw new Error(`JLPT ${file.filename}: no jmdict_seq column`);
    for (const row of rows) {
      const ref = row[column]?.trim() ?? "";
      if (!ref) {
        report.noEntry++;
        continue;
      }
      const lexemeId = lexemes.get(ref);
      if (lexemeId === undefined) {
        report.missing++;
        continue;
      }
      const earlier = levelOf.get(lexemeId);
      if (earlier !== undefined) {
        if (earlier !== rank) report.multiLevel++;
        continue;
      }
      levelOf.set(lexemeId, rank);
      out.add("lexeme_level", ["source_id", "lexeme_id", "scheme", "level", "rank"], src, lexemeId, "jlpt", list.level, rank);
      report.rows++;
    }
  }
  await out.flush(db);
  return report;
}
