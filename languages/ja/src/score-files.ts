import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { buildGold, goldSummary, hash, readGold, scoreAgainstGold, validate,
  type Annotation, type ScoredFields } from "@jargon/annotate";
import { normalizeReadings } from "./scoring.ts";

const { values } = parseArgs({ options: {
  gold: { type: "string" }, "gold-runs": { type: "string" }, records: { type: "string" }, baseline: { type: "boolean" },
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

function readAnnotations(file: string, baseline = false, keys?: ReadonlySet<string>) {
  const answers = new Map<string, ScoredFields>();
  const seen = new Set<string>();
  type Candidate = { key: string; annotation: Annotation; dropped?: ScoredFields["dropped"] };
  type Baseline = ScoredFields & { key: string; text: string };
  for (const row of rows<Candidate | Baseline>(file)) {
    if (!row || typeof row.key !== "string") throw new Error(`${file}: expected a keyed annotation record`);
    const { key } = row;
    if (seen.has(key)) throw new Error(`${file}: duplicate annotation ${key}`);
    seen.add(key);
    if (keys && !keys.has(key)) continue;
    const fields = baseline ? row as Baseline : (row as Candidate).annotation;
    if (!fields || typeof fields.text !== "string" || hash(fields.text) !== key) {
      throw new Error(`${file}: annotation key does not match its text (${key})`);
    }
    try {
      answers.set(key, normalizeReadings(fields.text, { ...validate(fields, fields.text), dropped: row.dropped }));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${file}: invalid annotation ${key}: ${message}`, { cause: error });
    }
  }
  return answers;
}

function readGoldRuns(directory: string) {
  const reviewers = [1, 2, 3].map((number) => readAnnotations(join(directory, `gold-${number}.jsonl`)));
  const all = [...new Set(reviewers.flatMap((reviewer) => [...reviewer.keys()]))].sort();
  if (!all.length || reviewers.some((reviewer) => reviewer.size !== all.length)) {
    throw new Error("Expected the same nonempty set of sentence keys in all three gold runs");
  }
  return { gold: buildGold(all, reviewers), all, heldOut: all.slice(Math.ceil(all.length / 2)) };
}

function main() {
  const goldRuns = values["gold-runs"];
  if (!values.records || Boolean(values.gold) === Boolean(goldRuns)) {
    throw new Error("Pass --records and exactly one of --gold or --gold-runs");
  }
  const { gold, all, heldOut } = goldRuns ? readGoldRuns(goldRuns) : readGold(rows(values.gold!));
  const answers = readAnnotations(values.records, values.baseline, new Set(all));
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
