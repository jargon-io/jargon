import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { parseArgs } from "node:util";
import { readEmbeddingInputs } from "./input.ts";
import { model, quantize, readVectors, textKey, writeVectors } from "./vectors.ts";

const pricePerMillion = 0.20;
const pricePerToken = pricePerMillion / 1_000_000;
const batchSize = 100;

const { positionals, values } = parseArgs({
  allowPositionals: true, options: { budget: { type: "string" } },
});
const [lexicon, corpus, vectors, output, ...extra] = positionals;
if (!lexicon || !corpus || !vectors || extra.length) {
  throw new Error("usage: pnpm embed:missing <lexicon pack> <sentence pack> <vectors.gz> [<new vectors.gz> --budget USD]");
}
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

const inputs = await readEmbeddingInputs(url, lexicon, corpus);
const wanted = new Map<string, string>();
for (const rows of [inputs.senses, inputs.sentences]) {
  for (const { text } of rows) wanted.set(textKey(text), model.documentPrefix + text);
}
const { kept, made } = await readVectors(vectors, new Set(wanted.keys()));
for (const key of kept.keys()) wanted.delete(key);
const missing = [...wanted];
const tokenEstimate = (text: string) => Math.ceil(Buffer.byteLength(text) / 3);
const tokenAllowance = (text: string) => Buffer.byteLength(text) + 16;
const estimate = missing.reduce((sum, [, text]) => sum + tokenEstimate(text), 0);
const maximum = missing.reduce((sum, [, text]) => sum + tokenAllowance(text), 0);
console.log(`${missing.length} missing texts. Estimated ${estimate} input tokens at $${pricePerMillion}/million = $${(estimate * pricePerToken).toFixed(4)} USD.`);
console.log(`Conservative allowance: ${maximum} tokens, $${(maximum * pricePerToken).toFixed(4)} USD.`);

if (values.budget === undefined || missing.length === 0) process.exit(0);
const budget = Number(values.budget);
if (!/^(?:\d+\.?\d*|\.\d+)$/.test(values.budget) || !Number.isFinite(budget) || budget <= 0 || !output) {
  throw new Error("A positive USD budget and new output file are required");
}
const apiKey = process.env.OPENROUTER_API_KEY;
if (!apiKey) throw new Error("OPENROUTER_API_KEY is required");

try {
  await access(output, constants.F_OK);
  throw new Error("Output file already exists");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}
if (budget < maximum * pricePerToken) throw new Error("Budget is below the conservative cost allowance");

async function embedBatch(batch: [string, string][], key: string) {
  const response = await fetch("https://openrouter.ai/api/v1/embeddings", {
    method: "POST", signal: AbortSignal.timeout(60_000), redirect: "error",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: model.id, input: batch.map(([, text]) => text),
      provider: { allow_fallbacks: false, max_price: { prompt: pricePerMillion, completion: 0, request: 0 } },
    }),
  });
  if (!response.ok) throw new Error(`Embedding request returned HTTP ${response.status}`);
  return await response.json() as {
    data?: { index: number; embedding: number[] }[]; usage?: { prompt_tokens?: number; cost?: number };
  };
}

function encodeBatch(batch: [string, string][], answers: Awaited<ReturnType<typeof embedBatch>>["data"]) {
  if (!Array.isArray(answers) || answers.length !== batch.length) throw new Error("Embedding response has the wrong number of vectors");
  const encoded = new Map<string, Buffer>();
  for (const { index, embedding } of answers) {
    const input = batch[index];
    if (!Number.isInteger(index) || !input || encoded.has(input[0]) || !Array.isArray(embedding)) {
      throw new Error("Invalid embedding response");
    }
    encoded.set(input[0], quantize(embedding));
  }
  return encoded;
}

let spent = 0;
let completed = 0;
let offset = 0;
const date = new Date().toISOString().slice(0, 10);
const firstDate = kept.size ? made.split("/")[0] : date;
const dates = firstDate === date ? date : `${firstDate}/${date}`;
try {
  for (; offset < missing.length; offset += batchSize) {
    const batch = missing.slice(offset, offset + batchSize);
    const allowance = batch.reduce((sum, [, text]) => sum + tokenAllowance(text), 0);
    if (spent + allowance * pricePerToken > budget) throw new Error("Budget is too low for the next batch");
    const { data, usage } = await embedBatch(batch, apiKey);
    const { prompt_tokens: tokens, cost } = usage ?? {};
    const knownCost = typeof cost === "number" && Number.isFinite(cost) && cost >= 0;
    if (knownCost) spent += cost;
    const encoded = encodeBatch(batch, data);
    for (const [key, vector] of encoded) kept.set(key, vector);
    completed += encoded.size;
    if (typeof tokens !== "number" || !Number.isSafeInteger(tokens) || tokens < 0 || tokens > allowance ||
        !knownCost || cost > allowance * pricePerToken || spent > budget) {
      throw new Error("Embedding usage exceeded the allowance or was unavailable");
    }
  }
} catch (error) {
  if (completed) {
    await writeVectors(output, dates, kept);
    console.error(`Saved ${completed} new vectors to ${output}. Use it as the input file to continue.`);
  }
  console.error(`Stopped at batch starting with text ${offset + 1}. Reported charges so far: $${spent.toFixed(4)} USD.`);
  throw error;
}
await writeVectors(output, dates, kept);
console.log(`Wrote ${kept.size} vectors. Provider-reported cost: $${spent.toFixed(4)} USD.`);
