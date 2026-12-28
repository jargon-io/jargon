import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { fetchPinned } from "@jargon/build";
import { Dictionary } from "@jargon/db";
import { runBatch } from "./batch.ts";
import { elevenLabs } from "./elevenlabs.ts";
import { pin } from "./pin.ts";
import type { SpeechProvider } from "./provider.ts";
import { readRecordings, sha256, speechCorpus } from "./recordings.ts";
import { ratingBatch, readJapaneseRatings, readRatingAnswer } from "./speakers.ts";

const { values } = parseArgs({
  options: {
    dir: { type: "string" }, limit: { type: "string" }, from: { type: "string" }, estimate: { type: "boolean" },
    provider: { type: "string" }, language: { type: "string", default: "ja" }, dataset: { type: "string" },
    "rating-batch": { type: "string" }, "rating-count": { type: "string", default: "100" },
    "ratings-answer": { type: "string", multiple: true },
  },
});
const url = process.env.DATABASE_URL;
const limit = Number(values.limit);
const ratingCount = Number(values["rating-count"]);
const ratingPath = values["rating-batch"];
if (!values.dir || !url || !Number.isSafeInteger(limit) || limit < 1) {
  throw new Error("Set DATABASE_URL and run pnpm speech:record --dir <directory> --limit <units> [--estimate]");
}
if (!Number.isSafeInteger(ratingCount) || ratingCount < 1 || (ratingPath && (!values.estimate || !ratingPath.endsWith(".batch.json")))) {
  throw new Error("Use --rating-batch <name.batch.json> with --estimate and a positive --rating-count");
}

const key = process.env.ELEVENLABS_API_KEY;
if (!values.provider && !key) throw new Error("Set ELEVENLABS_API_KEY or pass --provider <module>");
const provider = values.provider
  ? (await import(pathToFileURL(resolve(values.provider)).href) as { default: SpeechProvider }).default
  : elevenLabs(key!);
if (!provider || !provider.unit || typeof provider.quote !== "function" || typeof provider.synthesize !== "function") {
  throw new Error("The provider module must default-export a SpeechProvider");
}
const baseline = values.from ? await readFile(values.from) : await fetchPinned(pin, {
  directory: process.env.JARGON_SOURCE_DIR, mirror: process.env.JARGON_SOURCE_MIRROR,
});
const ratings = values.language === "ja"
  ? readJapaneseRatings(await readFile(new URL("../../../languages/ja/speech/ratings.jsonl", import.meta.url), "utf8"))
  : new Map<string, number>();
for (const answerPath of values["ratings-answer"] ?? []) {
  if (!answerPath.endsWith(".answer.json")) throw new Error("Expected a .answer.json file next to its .batch.json file");
  const batchPath = answerPath.replace(/\.answer\.json$/, ".batch.json");
  const batch = JSON.parse(await readFile(batchPath, "utf8")) as Parameters<typeof readRatingAnswer>[0];
  const answer: unknown = JSON.parse(await readFile(answerPath, "utf8"));
  for (const [key, male] of readRatingAnswer(batch, answer)) ratings.set(key, male);
}

const dictionary = await Dictionary.open(url, { dataset: values.dataset ?? process.env.JARGON_DATASET_ID, connections: 1 });
let candidates;
try {
  candidates = await dictionary.recordingSentences(speechCorpus, values.language!);
} finally {
  await dictionary.close();
}
let stopped = false;
const stop = () => { stopped = true; };
if (!values.estimate) {
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
try {
  const result = await runBatch({
    directory: resolve(values.dir), dataset: dictionary.dataset, baseline: readRecordings(baseline), baselineHash: sha256(baseline),
    candidates, ratings, provider, limit, estimate: values.estimate ?? false, stopped: () => stopped,
  });
  console.log(`Dataset: ${dictionary.dataset}`);
  if (result.account) {
    const { plan, limit, used, reserve } = result.account;
    console.log(`${provider.name} ${plan}: ${used} used, ${result.remaining} remaining of ${limit} ${provider.unit}, ${reserve} reserved`);
  }
  console.log(`Available for this invocation: ${result.available} ${provider.unit}`);
  if (values.estimate) {
    console.log(`Estimate: ${result.selected.length} sentences, ${result.characters} characters, ${result.cost.toFixed(2)} ${provider.unit} expected`);
    if (ratingPath) {
      const batch = ratingBatch(result.selected, ratings, ratingCount);
      if (batch) {
        await mkdir(dirname(ratingPath), { recursive: true });
        await writeFile(ratingPath, JSON.stringify(batch) + "\n", { flag: "wx" });
        console.log(`Wrote ${batch.sentences.length} speaker-rating items to ${ratingPath}`);
      } else {
        console.log("No selected sentences need speaker ratings.");
      }
    }
  } else {
    console.log(`Recordings file includes ${result.recorded} new sentences. This invocation sent ${result.characters} characters and charged or reserved ${result.cost} ${provider.unit}.`);
  }
  if (result.uncertain.length) console.warn(`Skipped ${result.uncertain.length} unresolved requests: ${result.uncertain.join(", ")}`);
  if (result.exhausted) console.log("The next request could exceed the available budget.");
} finally {
  process.removeListener("SIGINT", stop);
  process.removeListener("SIGTERM", stop);
}
