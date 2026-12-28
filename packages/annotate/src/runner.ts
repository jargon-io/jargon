import { randomUUID } from "node:crypto";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Tiktoken } from "js-tiktoken/lite";
import o200k from "js-tiktoken/ranks/o200k_base";
import { auditJournal, Journal, nanosPerDollar, type Result } from "./journal.ts";
import { batchAnswers, hash, responseFormat, validate, type Reference } from "./record.ts";

export type Item = { text: string; hints: number };
export type Rates = { prompt: number; completion: number; request: number };
export type Run = {
  model: string;
  provider: string;
  rates: Rates; // USD per token or request
  items: Item[];
  system: string;
  promptVersion: string;
  inputVersion: string;
  lexiconVersion: string;
  reference: Reference;
  prompt: (items: Item[]) => string;
  batchSize: number;
  attempts: number;
};

const tokenizer = new Tiktoken(o200k);
const responseBytes = Buffer.byteLength(JSON.stringify(responseFormat));

type Completion = {
  id?: string;
  usage?: { cost?: number; prompt_tokens?: number; completion_tokens?: number };
  choices?: { message?: { content?: string }; finish_reason?: string }[];
};

function costInNanos(rates: Rates, input: number, output: number): number {
  const cost = Math.ceil(nanosPerDollar * (rates.prompt * input + rates.completion * output + rates.request));
  if (!Number.isSafeInteger(cost)) throw new Error("Call cost is outside the supported range");
  return cost;
}

function request(run: Run, items: Item[]) {
  const user = run.prompt(items);
  const size = Buffer.byteLength(run.system) + Buffer.byteLength(user) + responseBytes;
  // A UTF-8 byte bound covers byte-level tokenization, with room for message
  // framing and the provider's structured-output wrapper.
  const inputLimit = size + 1024;
  const outputEstimate = 32 + items.reduce((n, item) => n + 30 + 44 * item.hints, 0);
  const outputLimit = Math.max(512, outputEstimate * 2);
  const body = {
    model: run.model,
    messages: [{ role: "system", content: run.system }, { role: "user", content: user }],
    response_format: responseFormat,
    max_tokens: outputLimit,
    reasoning: { effort: "none" },
    provider: {
      only: [run.provider],
      allow_fallbacks: false,
      require_parameters: true,
      max_price: {
        prompt: String(run.rates.prompt * 1e6),
        completion: String(run.rates.completion * 1e6),
        request: String(run.rates.request),
      },
    },
  };
  return { body, inputLimit, outputEstimate, maximum: costInNanos(run.rates, inputLimit, outputLimit) };
}

function* batches(run: Run, items: Item[], size: number): Generator<Item[]> {
  for (let start = 0; start < items.length;) {
    let end = Math.min(start + size, items.length);
    while (end - start > 1 && request(run, items.slice(start, end)).inputLimit > 120_000) {
      end = start + Math.ceil((end - start) / 2);
    }
    yield items.slice(start, end);
    start = end;
  }
}

function verifyRun(run: Run): void {
  if (!run.items.length) throw new Error("No sentences in the run");
  if (new Set(run.items.map(({ text }) => text)).size !== run.items.length) throw new Error("Duplicate sentence text");
  if (!Number.isSafeInteger(run.batchSize) || run.batchSize < 1 || !Number.isSafeInteger(run.attempts) || run.attempts < 1) {
    throw new Error("Batch size and attempt limit must be positive integers");
  }
  if (Object.values(run.rates).some((value) => !Number.isFinite(value) || value < 0)
      || !(run.rates.prompt > 0) || !(run.rates.completion > 0)) throw new Error("Missing or invalid model rates");
}

export function estimate(run: Run) {
  verifyRun(run);
  let calls = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let estimated = 0;
  let reserved = 0;
  for (const batch of batches(run, run.items, run.batchSize)) {
    const call = request(run, batch);
    const input = tokenizer.encode(JSON.stringify([call.body.messages, responseFormat]), [], []).length;
    calls++;
    inputTokens += input;
    outputTokens += call.outputEstimate;
    estimated += costInNanos(run.rates, input, call.outputEstimate);
    reserved += call.maximum;
  }
  return {
    model: run.model, provider: run.provider, rates: run.rates, sentences: run.items.length, calls,
    inputTokens, inputTokenizer: "o200k_base proxy", outputTokens, estimatedUsd: estimated / nanosPerDollar,
    firstPassCeilingUsd: reserved / nanosPerDollar,
  };
}

async function complete(body: object, key: string, send: typeof fetch, signal?: AbortSignal): Promise<Completion> {
  const timeout = AbortSignal.timeout(180_000);
  const response = await send("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error(`OpenRouter returned HTTP ${response.status}`);
  return await response.json() as Completion;
}

function checkAnswers(answer: Completion, batch: Item[], run: Run) {
  const records: Result[] = [];
  const rejected: { key: string; error: string }[] = [];
  let answers = new Map<number, unknown>();
  try {
    const choice = answer.choices?.[0];
    if (choice?.finish_reason === "stop" && typeof choice.message?.content === "string") {
      answers = batchAnswers(JSON.parse(choice.message.content), batch.length);
    }
  } catch {
    // A malformed completion is billed and its sentences can be retried.
  }
  for (const [index, { text }] of batch.entries()) {
    const key = hash(text);
    try {
      const value = answers.get(index + 1);
      if (!value) throw new Error("Missing or duplicate answer");
      const fields = validate(value, text, run.reference);
      records.push({ key, annotation: { text, ...fields, by: {
        model: run.model, prompt: run.promptVersion, lexicon: run.lexiconVersion,
      } } });
    } catch (error) {
      rejected.push({ key, error: error instanceof Error ? error.message : "Invalid annotation" });
    }
  }
  return { records, rejected };
}

export function writeRecords(path: string, rows: Iterable<unknown>): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, Array.from(rows, (row) => JSON.stringify(row) + "\n").join(""));
  renameSync(temporary, path);
}

function fingerprint(run: Run) {
  return hash(JSON.stringify([run.model, run.provider, run.rates, run.system, run.promptVersion,
    run.inputVersion, run.lexiconVersion, run.batchSize, run.attempts, responseFormat, run.items.map(({ text }) => hash(text))]));
}

export function auditRun(run: Run, path: string) {
  return auditJournal(path, fingerprint(run));
}

export async function annotate(
  run: Run, options: { budget: number; journal: string; output: string; apiKey: string; signal?: AbortSignal }, send = fetch,
) {
  verifyRun(run);
  const cap = Math.floor(options.budget * nanosPerDollar);
  if (!Number.isSafeInteger(cap) || cap < 1 || !options.apiKey || resolve(options.journal) === resolve(options.output)) {
    throw new Error("Paid runs need a positive budget, an API key and separate journal and output paths");
  }
  mkdirSync(dirname(options.journal), { recursive: true });
  const keys = run.items.map(({ text }) => hash(text));
  const journal = new Journal(options.journal, { kind: "run", fingerprint: fingerprint(run), cap });
  let stoppedAtBudget = false;
  try {
    rounds: for (let round = 0; round < run.attempts; round++) {
      const pending = run.items.filter(({ text }) => {
        const key = hash(text);
        return !journal.records.has(key) && (journal.attempts.get(key) ?? 0) <= round;
      });
      for (const batch of batches(run, pending, run.batchSize)) {
        options.signal?.throwIfAborted();
        const call = request(run, batch);
        const id = randomUUID();
        if (!journal.reserve({ kind: "reserve", id, keys: batch.map(({ text }) => hash(text)), maximum: call.maximum })) {
          stoppedAtBudget = true;
          break rounds;
        }
        const answer = await complete(call.body, options.apiKey, send, options.signal);
        const usage = answer.usage;
        if (typeof answer.id !== "string" || !usage || typeof usage.cost !== "number" || !Number.isFinite(usage.cost) || usage.cost < 0
            || !Number.isSafeInteger(Math.ceil(usage.cost * nanosPerDollar))
            || !Number.isSafeInteger(usage.prompt_tokens) || usage.prompt_tokens! < 0
            || !Number.isSafeInteger(usage.completion_tokens) || usage.completion_tokens! < 0) {
          throw new Error("OpenRouter did not report a usable charge. The reservation remains in the journal.");
        }
        journal.finish({ kind: "finish", id, generation: answer.id, cost: Math.ceil(usage.cost * nanosPerDollar),
          inputTokens: usage.prompt_tokens!, outputTokens: usage.completion_tokens!, ...checkAnswers(answer, batch, run) });
      }
    }
    return {
      model: run.model, records: journal.records.size, requested: keys.length, spentUsd: journal.spent / nanosPerDollar,
      pendingUsd: journal.reserved / nanosPerDollar, stoppedAtBudget,
    };
  } finally {
    try {
      writeRecords(options.output, keys.flatMap((key) => journal.records.get(key) ?? []));
    } finally {
      journal.close();
    }
  }
}
