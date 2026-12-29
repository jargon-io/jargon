import { join } from "node:path";
import { parseArgs } from "node:util";
import { buildGold, goldSummary, readAnnotations, readGold, rows, scoreAgainstGold,
  splitSentenceKeysByRank } from "@jargon/annotate";
import { normalizeReadings } from "./scoring.ts";

const { values } = parseArgs({ options: {
  gold: { type: "string" }, "gold-runs": { type: "string" }, records: { type: "string" }, baseline: { type: "boolean" },
} });

function readGoldRuns(directory: string) {
  const reviewers = [1, 2, 3].map((number) =>
    readAnnotations(join(directory, `gold-${number}.jsonl`), { normalize: normalizeReadings }));
  const all = [...new Set(reviewers.flatMap((reviewer) => [...reviewer.keys()]))].sort();
  if (!all.length || reviewers.some((reviewer) => reviewer.size !== all.length)) {
    throw new Error("Expected the same nonempty set of sentence keys in all three gold runs");
  }
  return { gold: buildGold(all, reviewers), all, heldOut: splitSentenceKeysByRank(all)["held-out"] };
}

function main() {
  const goldRuns = values["gold-runs"];
  if (!values.records || Boolean(values.gold) === Boolean(goldRuns)) {
    throw new Error("Pass --records and exactly one of --gold or --gold-runs");
  }
  const { gold, all, heldOut } = goldRuns ? readGoldRuns(goldRuns) : readGold(rows(values.gold!));
  const answers = readAnnotations(values.records, {
    baseline: values.baseline, keys: new Set(all), normalize: normalizeReadings,
  });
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
