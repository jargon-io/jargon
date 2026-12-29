import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { disagreements } from "@jargon/annotate";
import { readRecords } from "./annotation-records.ts";
import { normalizeReadings } from "./scoring.ts";

const { values } = parseArgs({ options: { left: { type: "string" }, right: { type: "string" } } });
if (!values.left || !values.right) throw new Error("Pass --left and --right annotation JSONL files");

const read = (file: string) => new Map([...readRecords(readFileSync(file))].map(([key, { annotation, dropped }]) =>
  [key, { ...normalizeReadings(annotation.text, { ...annotation, dropped }), text: annotation.text }]));
console.log(JSON.stringify(disagreements(read(values.left), read(values.right)), null, 2));
