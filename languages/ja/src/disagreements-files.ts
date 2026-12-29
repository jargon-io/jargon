import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { disagreements } from "@jargon/annotate";
import { readRecords } from "./annotation-records.ts";
import { normalizeReadings } from "./scoring.ts";

const { values } = parseArgs({ options: { left: { type: "string" }, right: { type: "string" } } });
if (!values.left || !values.right) throw new Error("Pass --left and --right annotation JSONL files");

const left = readRecords(readFileSync(values.left));
const right = readRecords(readFileSync(values.right));
for (const [key, { annotation }] of left) {
  const other = right.get(key);
  if (other && annotation.by?.lexicon !== other.annotation.by?.lexicon) {
    throw new Error(`Annotations use different dictionaries for ${key}`);
  }
}
const scoring = (records: typeof left) => new Map([...records].map(([key, { annotation, dropped }]) =>
  [key, { ...normalizeReadings(annotation.text, { ...annotation, dropped }), text: annotation.text }]));
console.log(JSON.stringify(disagreements(scoring(left), scoring(right)), null, 2));
