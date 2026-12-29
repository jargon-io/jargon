import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { lexiconGaps, readAnnotations } from "@jargon/annotate";
import { indexLexicon, kanaKey, type Input } from "./annotation.ts";

try {
  const { values } = parseArgs({ options: { input: { type: "string" }, records: { type: "string" } } });
  if (!values.input || !values.records) throw new Error("Pass --input for the pinned sample and --records for its annotation JSONL");
  const input = JSON.parse(readFileSync(values.input, "utf8")) as Input;
  const { spellings } = indexLexicon(input.lexicon);
  const report = lexiconGaps(readAnnotations(values.records), (surface) =>
    (spellings.get(kanaKey(surface)) ?? []).map(({ entry }) => entry));
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
