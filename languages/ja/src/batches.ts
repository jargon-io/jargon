import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { annotationOutputSchema, answerSchema, batchSchema, BatchQueue, hash, sentenceSplit,
  validateBatchAnswer } from "@jargon/annotate";
import particlePoints from "../particle-points.json" with { type: "json" };
import { prepare, type Input } from "./annotation.ts";
import { readLookups } from "./annotation-records.ts";

const { positionals: [command], values } = parseArgs({
  allowPositionals: true,
  options: {
    input: { type: "string" }, out: { type: "string" }, "gold-only": { type: "boolean" },
    "batch-size": { type: "string" }, batch: { type: "string" }, "batch-id": { type: "string" },
    answer: { type: "string" }, split: { type: "string" }, "lookup-from": { type: "string" },
  },
});

function required(name: "input" | "out" | "batch" | "batch-id" | "answer"): string {
  const value = values[name];
  if (!value) throw new Error(`Pass --${name}`);
  return value;
}

function read(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function batchSamples(input: Input, batch: unknown) {
  if (typeof batch !== "object" || batch === null || !("sentences" in batch) || !Array.isArray(batch.sentences)) {
    throw new Error("Batch metadata does not match the pinned input");
  }
  const keys = new Set<unknown>(batch.sentences);
  const samples = input.samples.filter(({ text }) => keys.has(hash(text)));
  // A batch containing a text that repeats in the input can only come from
  // the gold queue, since claims require distinct texts in their scope.
  return new Set(samples.map(({ text }) => text)).size === samples.length ? samples : samples.filter(({ gold }) => gold);
}

async function main() {
  if (command === "schema") return { batch: batchSchema, answer: answerSchema, output: annotationOutputSchema };
  if (!command || !["claim", "resume", "release", "check", "import", "status", "records", "keys"].includes(command)) {
    throw new Error("Choose claim, resume, release, check, import, status, records, keys or schema");
  }
  const bytes = readFileSync(required("input"));
  const input = JSON.parse(bytes.toString()) as Input;
  const batch = command === "check" ? read(required("batch")) : undefined;
  let samples = command === "check" ? batchSamples(input, batch)
    : input.samples.filter(({ gold }) => !values["gold-only"] || gold);
  if ((command !== "check" && !samples.length) || new Set(samples.map(({ text }) => text)).size !== samples.length) {
    throw new Error("Expected distinct sample sentences");
  }
  const split = values.split;
  if (split !== undefined) {
    if (command === "check") throw new Error("Check reads the sentence keys from the batch file");
    if (split !== "development" && split !== "held-out") throw new Error("Pass development or held-out to --split");
    samples = samples.filter(({ text }) => sentenceSplit(hash(text)) === split);
    if (!samples.length) throw new Error(`No sentences in the ${split} split`);
  }
  const lookup = values["lookup-from"] === undefined ? undefined : readLookups(values["lookup-from"], input);
  if (command === "keys") {
    const selected = samples.filter(({ text }) => !lookup || lookup.lookups.has(text));
    for (const key of selected.map(({ text }) => hash(text)).sort()) console.log(key);
    return undefined;
  }
  const prepared = prepare(input, samples, lookup?.lookups);
  const items = new Map(prepared.items.map((item) => [hash(item.text), item]));
  const inputVersion = lookup ? hash(JSON.stringify([hash(bytes), lookup.digest])) : hash(bytes);
  const source = { ...prepared, inputVersion, grammarBySense: particlePoints,
    texts: new Map([...items].map(([key, { text }]) => [key, text])),
    prompt: (keys: readonly string[]) => prepared.prompt(keys.map((key) => items.get(key)!)),
  };

  if (command === "check") {
    const result = validateBatchAnswer(source, batch, read(required("answer")));
    if (result.rejected.length) process.exitCode = 1;
    return { accepted: result.records.map(({ key }) => key), rejected: result.rejected,
      repaired: result.records.filter(({ dropped }) => dropped?.length).map(({ key, dropped }) => ({ key, dropped })) };
  }
  const queue = new BatchQueue(required("out"), source);
  switch (command) {
    case "claim":
      return queue.claim(Number(values["batch-size"] ?? "1"));
    case "resume":
      return queue.resume(required("batch-id"));
    case "release":
      return queue.release(required("batch-id"));
    case "import": {
      const result = await queue.submit(required("batch-id"), read(required("answer")));
      if (result.rejected.length) process.exitCode = 1;
      return result;
    }
    case "status":
      return queue.status();
    case "records":
      for (const result of queue.records()) console.log(JSON.stringify(result));
      return undefined;
  }
}

main().then((result) => {
  if (result !== undefined) console.log(JSON.stringify(result, null, 2));
}).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
