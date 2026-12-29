import { gunzipSync } from "node:zlib";
import { CopyRows, insertSource, type Db } from "@jargon/build";
import { license, pins } from "./pins.ts";

const version = "2026-12-29";
const project = "https://github.com/jargon-io/jargon";
const tag = `zipf-estimates-${version}`;
const filename = "zipf-estimates-final.jsonl.gz";
const model = "gemini-4-hydrogen";
const prompt = "zipf-v2";
const id = `ja-${model}-${prompt}`;

export const zipfEstimates = {
  filename,
  url: `${project}/releases/download/${tag}/${filename}`,
  sha256: "6f4f2bf4c9eb08de21ba0e2528876398b7721f51a092bd1da5ce5b2c01e33cc0",
} as const;

export async function ingestZipfEstimates(db: Db, input: Buffer): Promise<number> {
  const words = await db<{ id: number; source_ref: string; listed: boolean }[]>`
    SELECT l.id, l.source_ref, coalesce(f.listed, false) AS listed
    FROM lexeme l LEFT JOIN (
      SELECT DISTINCT lexeme_id, true AS listed FROM lexeme_frequency
      WHERE scheme = 'zipf' AND written_form_id IS NOT NULL
    ) f ON f.lexeme_id = l.id
    WHERE l.source_id = ${pins.jmdict.id}`;
  const byEntry = new Map(words.map((word) => [word.source_ref, word]));
  const rows = new CopyRows();
  const lines = gunzipSync(input).toString("utf8").trimEnd().split("\n");
  for (const [index, line] of lines.entries()) {
    const record = JSON.parse(line) as {
      entry: string; source: string; model: string; prompt: string; zipf: number;
    };
    const word = byEntry.get(record.entry);
    if (!word || word.listed || record.source !== pins.jmdict.id || record.model !== model || record.prompt !== prompt || !Number.isFinite(record.zipf)) {
      throw new Error(`${filename}:${index + 1}: invalid, unexpected or duplicate estimate for entry ${record.entry}`);
    }
    byEntry.delete(record.entry);
    // The pinned source file also keeps register. Ratings use only the estimate.
    rows.add("lexeme_frequency", ["source_id", "lexeme_id", "scheme", "value"], id, word.id, "zipf", record.zipf);
  }
  for (const word of byEntry.values()) {
    if (!word.listed) throw new Error(`${filename}: no frequency for JMdict entry ${word.source_ref}`);
  }

  await insertSource(db, [
    id, "Japanese word frequency estimates", "Jargon", version, `${project}/releases/tag/${tag}`,
    zipfEstimates.url, zipfEstimates.sha256, license, "https://creativecommons.org/licenses/by-sa/4.0/",
    "Jargon estimates the frequency and register of Japanese words from entries in JMdict.",
  ], { language: "ja", corpus: null }, {
    kind: "model", task: "word-frequencies", model: `google/${model}`, modelName: "Gemini 4 Hydrogen", provider: "Google",
    method: `${project}/releases/download/${tag}/calibration.md`, methodVersion: prompt,
    given: "JMdict spellings, readings, glosses and parts of speech",
  });
  await rows.flush(db);
  return lines.length;
}
