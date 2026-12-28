import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { goldSummary, hash, readGold, scoreAgainstGold, validate,
  type Annotation, type GoldRow, type ScoredFields } from "@jargon/annotate";
import { normalizeReadings } from "./scoring.ts";

const { values } = parseArgs({ options: {
  gold: { type: "string" }, records: { type: "string" }, baseline: { type: "boolean" },
} });

function* rows<T>(file: string): Generator<T> {
  for (const [index, line] of readFileSync(file, "utf8").split("\n").entries()) {
    if (!line.trim()) continue;
    try {
      yield JSON.parse(line) as T;
    } catch {
      throw new Error(`Invalid JSON in ${file} on line ${index + 1}`);
    }
  }
}

function main() {
  if (!values.gold || !values.records) throw new Error("Pass --gold and --records");
  const goldRows = [...rows<GoldRow>(values.gold)];
  if (!goldRows.length || goldRows.some(({ key, text }) => typeof text !== "string" || hash(text) !== key)) {
    throw new Error("Expected gold rows keyed by their sentence text");
  }
  const { gold, all, heldOut } = readGold(goldRows);
  const answers = new Map<string, ScoredFields>();
  const seen = new Set<string>();
  type Candidate = { key: string; annotation: Annotation; dropped?: ScoredFields["dropped"] };
  type Baseline = ScoredFields & { key: string; text: string };
  for (const row of rows<Candidate | Baseline>(values.records)) {
    const { key } = row;
    if (seen.has(key)) throw new Error(`Duplicate annotation ${key}`);
    seen.add(key);
    if (!gold.has(key)) continue;
    const fields = values.baseline ? row as Baseline : (row as Candidate).annotation;
    if (!fields || typeof fields.text !== "string" || hash(fields.text) !== key) {
      throw new Error(`Annotation key does not match its text: ${key}`);
    }
    answers.set(key, normalizeReadings(fields.text, { ...validate(fields, fields.text), dropped: row.dropped }));
  }
  const score = (keys: string[]) => ({ sentences: keys.length, goldFields: goldSummary(gold, keys),
    ...scoreAgainstGold(gold, keys, answers) });
  console.log(JSON.stringify({ allGold: score(all), heldOut: score(heldOut) }, null, 2));
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
