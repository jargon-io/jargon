import { randomUUID } from "node:crypto";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Tiktoken } from "js-tiktoken/lite";
import o200k from "js-tiktoken/ranks/o200k_base";
import { auditJournal, Journal, nanosPerDollar, type Result } from "./journal.ts";
import { addGrammarBySense, batchAnswers, hash, responseFormat, validate, type DroppedField,
  type GrammarBySense, type Reference } from "./record.ts";

export type Item = { text: string; hints: number };
export type Rates = { prompt: number; completion: number; request: number };
type CacheRates = { read: number; write?: number; writeSurcharge?: boolean };
const reasoningEfforts = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
type ReasoningEffort = typeof reasoningEfforts[number];
type Reasoning = { effort: "none" } | { effort: Exclude<ReasoningEffort, "none">; outputTokens: number };
type ReasoningSupport = { mandatory?: boolean; supported_efforts?: string[] | null };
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
  grammarBySense?: GrammarBySense;
  prompt: (items: Item[]) => string;
  batchSize: number;
  attempts: number;
  reasoning?: Reasoning;
  cache?: CacheRates; // A write rate enables an explicit system-message breakpoint.
  maxInputTokens?: number;
  rejectionRate?: number;
};

const tokenizer = new Tiktoken(o200k);
const responseBytes = Buffer.byteLength(JSON.stringify(responseFormat));
const maximumInputTokens = 256_000;
const maximumOutputTokens = 16_384;
type RequestLimits = { context: number; output: number };
const defaultLimits: RequestLimits = { context: maximumInputTokens + maximumOutputTokens, output: maximumOutputTokens };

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

function perMillion(rate: number): string {
  return Number((rate * 1e6).toPrecision(12)).toString();
}

function systemMessage(run: Run) {
  const content = run.cache?.write === undefined ? run.system : [
    { type: "text", text: run.system, cache_control: { type: "ephemeral" } },
  ];
  return { role: "system", content };
}

function coldPromptRate(run: Run): number {
  const write = run.cache?.write ?? 0;
  return run.cache?.writeSurcharge ? run.rates.prompt + write : Math.max(run.rates.prompt, write);
}

function request(run: Run, items: Item[]) {
  const user = run.prompt(items);
  // A UTF-8 byte bound covers byte-level tokenization, with room for message
  // framing and any schema included before the cache breakpoint.
  const prefixLimit = Buffer.byteLength(run.system) + responseBytes + 1024;
  const inputLimit = prefixLimit + Buffer.byteLength(user);
  const answerEstimate = 32 + items.reduce((n, item) => n + 30 + 44 * item.hints, 0);
  const reasoningTokens = run.reasoning && run.reasoning.effort !== "none" ? run.reasoning.outputTokens : 0;
  const outputEstimate = answerEstimate + reasoningTokens;
  const outputLimit = Math.max(512, answerEstimate * 2) + reasoningTokens;
  const promptPrice = perMillion(run.rates.prompt);
  const completionPrice = perMillion(run.rates.completion);
  const body = {
    model: run.model,
    messages: [systemMessage(run), { role: "user", content: user }],
    response_format: responseFormat,
    max_tokens: outputLimit,
    ...(run.reasoning ? { reasoning: { effort: run.reasoning.effort } } : {}),
    usage: { include: true },
    provider: {
      only: [run.provider],
      allow_fallbacks: false,
      require_parameters: true,
      max_price: {
        prompt: promptPrice,
        completion: completionPrice,
        request: String(run.rates.request),
      },
    },
  };
  const priceCeiling = { prompt: Math.max(run.rates.prompt, Number(promptPrice) / 1e6),
    completion: Math.max(run.rates.completion, Number(completionPrice) / 1e6), request: run.rates.request };
  const writePremium = coldPromptRate(run) - run.rates.prompt;
  const maximum = costInNanos(priceCeiling, inputLimit, outputLimit)
    + Math.ceil(prefixLimit * writePremium * nanosPerDollar);
  if (!Number.isSafeInteger(maximum)) throw new Error("Call cost is outside the supported range");
  return { body, inputLimit, outputEstimate, reasoningTokens, maximum };
}

function fits(run: Run, call: ReturnType<typeof request>, limits: RequestLimits): boolean {
  return call.inputLimit <= (run.maxInputTokens ?? maximumInputTokens) && call.body.max_tokens <= limits.output
    && call.inputLimit + call.body.max_tokens <= limits.context;
}

function* batches(run: Run, items: Item[], size: number, limits = defaultLimits): Generator<Item[]> {
  for (let start = 0; start < items.length;) {
    let end = Math.min(start + size, items.length);
    let batch = items.slice(start, end);
    let call = request(run, batch);
    while (!fits(run, call, limits)) {
      if (end - start === 1) throw new Error("One sentence exceeds the request token bounds");
      end = start + Math.ceil((end - start) / 2);
      batch = items.slice(start, end);
      call = request(run, batch);
    }
    yield batch;
    start = end;
  }
}

type PriceKey = keyof Rates | "input_cache_read" | "input_cache_write" | "internal_reasoning";
type EndpointPrice = Partial<Record<PriceKey, string>> & { min_prompt_tokens?: number };

function checkReasoning(effort: ReasoningEffort | undefined, support: ReasoningSupport | undefined, subject: string) {
  if (effort === undefined || !support) return;
  const unsupported = effort === "none" ? support.mandatory
    : support.supported_efforts && !support.supported_efforts.includes(effort);
  if (unsupported) {
    throw new Error(`${subject} does not advertise reasoning effort ${effort}`);
  }
}

export async function verifyRoute(run: Run, signal?: AbortSignal, send = fetch): Promise<RequestLimits> {
  verifyRun(run);
  const modelPath = run.model.split("/").map(encodeURIComponent).join("/");
  const lookup = async (path: string, subject: string) => {
    const timeout = AbortSignal.timeout(15_000);
    const response = await send(`https://openrouter.ai/api/v1/models${path}`, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) throw new Error(httpMessage(`OpenRouter ${subject}`, response.status, await readError(response)));
    return response;
  };
  const response = await lookup(`/${modelPath}/endpoints`, "endpoint lookup");
  const { data } = await response.json() as { data?: { reasoning?: ReasoningSupport; endpoints?: {
    tag: string; supported_parameters: string[]; context_length: number; max_completion_tokens: number | null;
    pricing: EndpointPrice & { overrides?: EndpointPrice[] }; supports_implicit_caching?: boolean; reasoning?: ReasoningSupport;
  }[] } };
  const endpoint = data?.endpoints?.find(({ tag }) => tag === run.provider);
  const parameters = ["response_format", "structured_outputs", "max_tokens"];
  if (!endpoint || !parameters.every((parameter) => endpoint.supported_parameters.includes(parameter))) {
    throw new Error("Selected provider does not advertise the configured request parameters");
  }
  if (run.reasoning) {
    if (!endpoint.supported_parameters.some((name) => name === "reasoning" || name === "reasoning_effort")) {
      throw new Error("Selected provider does not advertise reasoning request parameters");
    }
    const { effort } = run.reasoning;
    checkReasoning(effort, endpoint.reasoning, "Selected provider");
    checkReasoning(effort, data?.reasoning, "Selected model");
    if (endpoint.reasoning?.supported_efforts === undefined && data?.reasoning?.supported_efforts === undefined) {
      const catalog = await lookup("", "model lookup");
      const { data: models } = await catalog.json() as { data?: { id: string; reasoning?: ReasoningSupport }[] };
      if (!Array.isArray(models)) throw new Error("OpenRouter model lookup did not return a model list");
      checkReasoning(effort, models.find(({ id }) => id === run.model)?.reasoning, "Selected model");
    }
  }
  const limits = { context: Math.min(defaultLimits.context, endpoint.context_length),
    output: Math.min(defaultLimits.output, endpoint.max_completion_tokens ?? endpoint.context_length) };
  for (const batch of batches(run, run.items, run.batchSize)) {
    if (!fits(run, request(run, batch), limits)) throw new Error("Estimated batches exceed provider limits. Reduce the batch size and estimate again");
  }
  const prices = [endpoint.pricing, ...(endpoint.pricing.overrides ?? []).filter(({ min_prompt_tokens }) =>
    (min_prompt_tokens ?? 0) <= (run.maxInputTokens ?? maximumInputTokens))];
  const caps: Partial<Record<PriceKey, number>> = { ...run.rates };
  if (run.reasoning?.effort !== "none") caps.internal_reasoning = run.rates.completion;
  if (run.cache) {
    caps.input_cache_read = run.cache.read;
    if (run.cache.write !== undefined) caps.input_cache_write = run.cache.write;
    else if (!endpoint.supports_implicit_caching) throw new Error("Selected provider does not advertise implicit caching");
  }
  for (const [kind, rate] of Object.entries(caps) as [PriceKey, number][]) {
    const base = endpoint.pricing[kind] ?? (kind === "request" || kind === "internal_reasoning" ? "0" : undefined);
    if (prices.some((tier) => !(Number(tier[kind] ?? base) <= rate))) {
      throw new Error(`Selected provider's ${kind} price exceeds the pinned rate or is unavailable`);
    }
  }
  return limits;
}

function verifyRun(run: Run): void {
  if (!run.items.length) throw new Error("No sentences in the run");
  if (new Set(run.items.map(({ text }) => text)).size !== run.items.length) throw new Error("Duplicate sentence text");
  if (!Number.isSafeInteger(run.batchSize) || run.batchSize < 1 || !Number.isSafeInteger(run.attempts) || run.attempts < 1) {
    throw new Error("Batch size and attempt limit must be positive integers");
  }
  if ([run.rates.prompt, run.rates.completion, run.rates.request].some((value) => !Number.isFinite(value) || value < 0)
      || !(run.rates.prompt > 0) || !(run.rates.completion > 0)) throw new Error("Missing or invalid model rates");
  if (run.cache) {
    const { read, write, writeSurcharge } = run.cache;
    if (!Number.isFinite(read) || read < 0 || read > run.rates.prompt
        || (write !== undefined && (!Number.isFinite(write) || write < 0))
        || (writeSurcharge && write === undefined)) throw new Error("Invalid cache rates");
  }
  if (run.reasoning !== undefined && (!run.reasoning || !reasoningEfforts.includes(run.reasoning.effort)
      || (run.reasoning.effort !== "none" && (!Number.isSafeInteger(run.reasoning.outputTokens)
        || run.reasoning.outputTokens < 1 || run.reasoning.outputTokens > maximumOutputTokens - 512)))) {
    throw new Error("Invalid reasoning effort or output token allowance");
  }
  if (run.rejectionRate !== undefined && (!Number.isFinite(run.rejectionRate)
      || run.rejectionRate < 0 || run.rejectionRate > 1)) throw new Error("Invalid rejection rate");
  if (run.maxInputTokens !== undefined && (!Number.isSafeInteger(run.maxInputTokens)
      || run.maxInputTokens < 1 || run.maxInputTokens > maximumInputTokens)) throw new Error("Invalid input token limit");
}

export function estimate(run: Run, inputCounts = new Map<string, number>()) {
  verifyRun(run);
  let calls = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let reasoningTokens = 0;
  let estimated = 0;
  let warm = 0;
  let reserved = 0;
  const prefixTokens = run.cache ? tokenizer.encode(run.system, [], []).length : 0;
  const price = (call: ReturnType<typeof request>) => {
    const payload = JSON.stringify([call.body.messages, responseFormat]);
    const key = hash(payload);
    let input = inputCounts.get(key);
    if (input === undefined) {
      input = tokenizer.encode(payload, [], []).length;
      inputCounts.set(key, input);
    }
    const prefix = Math.min(prefixTokens, input);
    const cold = costInNanos(run.rates, input, call.outputEstimate)
      + Math.ceil(prefix * (coldPromptRate(run) - run.rates.prompt) * nanosPerDollar);
    return { input, prefix, cold };
  };
  for (const batch of batches(run, run.items, run.batchSize)) {
    const call = request(run, batch);
    const { input, prefix, cold } = price(call);
    calls++;
    inputTokens += input;
    outputTokens += call.outputEstimate;
    reasoningTokens += call.reasoningTokens;
    const uncached = costInNanos(run.rates, input - prefix, call.outputEstimate);
    estimated += cold;
    warm += run.cache && calls > 1 ? uncached + Math.ceil(prefix * run.cache.read * nanosPerDollar) : cold;
    reserved += call.maximum;
  }
  const retrySentencesPerRound = Math.ceil(run.items.length * (run.rejectionRate ?? 0));
  // Budget for the most expensive rejected sentences to need every remaining
  // attempt, each with a fresh prefix. Actual retries can share a request.
  const retry = run.attempts > 1 && retrySentencesPerRound
    ? run.items.map((item) => price(request(run, [item])).cold).sort((a, b) => b - a)
      .slice(0, retrySentencesPerRound).reduce((sum, cost) => sum + cost, 0) * (run.attempts - 1)
    : 0;
  return {
    model: run.model, provider: run.provider, rates: run.rates, sentences: run.items.length, calls,
    inputTokens, inputTokenizer: "o200k_base proxy", outputTokens,
    ...(run.reasoning ? { reasoningEffort: run.reasoning.effort, reasoningTokens } : {}), estimatedUsd: estimated / nanosPerDollar,
    ...(run.cache ? { cacheRates: run.cache, cachePrefixTokens: prefixTokens, warmCacheEstimatedUsd: warm / nanosPerDollar } : {}),
    firstPassCeilingUsd: reserved / nanosPerDollar,
    rejectionRate: run.rejectionRate ?? 0, retrySentencesPerRound: run.attempts > 1 ? retrySentencesPerRound : 0,
    retryEstimatedUsd: retry / nanosPerDollar, withRetriesEstimatedUsd: (estimated + retry) / nanosPerDollar,
  };
}

type ProviderError = Completion & { error?: { code?: number; message?: string; metadata?: { raw?: string } } };
type NoCompletion = { status: number; retryAfter: number; message: string };

async function readError(response: Response): Promise<{ body?: ProviderError; message: string }> {
  const raw = await response.text();
  let body: ProviderError | undefined;
  try {
    body = JSON.parse(raw) as ProviderError;
  } catch {
    return { message: raw.replace(/\s+/gu, " ").trim().slice(0, 512) };
  }
  const message = body?.error?.message;
  const detail = body?.error?.metadata?.raw;
  return { body, message: [message, detail === message ? undefined : detail]
    .filter((part) => typeof part === "string").join(". ").replace(/\s+/gu, " ").trim().slice(0, 1024) };
}

function httpMessage(subject: string, status: number, { message }: { message: string }): string {
  return `${subject} returned HTTP ${status}${message ? `: ${message}` : ""}`;
}

function retryDelay(header: string | null): number {
  if (header === null) return 0;
  const delay = /^\d+$/u.test(header.trim()) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isNaN(delay) || delay < 0 ? 0 : delay;
}

async function complete(
  body: object, key: string, send: typeof fetch, signal?: AbortSignal,
): Promise<{ completion: Completion } | { httpError: NoCompletion }> {
  const timeout = AbortSignal.timeout(180_000);
  const response = await send("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) {
    const { body: error, message } = await readError(response);
    const summary = httpMessage("OpenRouter", response.status, { message });
    if (error?.id || error?.usage || error?.choices?.length) {
      throw new Error(`${summary} (generation may exist). The reservation remains in the journal`);
    }
    if (response.status >= 500 && (typeof error?.error?.code !== "number" || typeof error.error.message !== "string")) {
      throw new Error(`${summary} (no error envelope). The reservation remains in the journal`);
    }
    return { httpError: { status: response.status, message, retryAfter: retryDelay(response.headers.get("Retry-After")) } };
  }
  return { completion: await response.json() as Completion };
}

function usable(usage: Completion["usage"]): usage is { cost: number; prompt_tokens: number; completion_tokens: number } {
  return typeof usage?.cost === "number" && usage.cost >= 0 && Number.isSafeInteger(Math.ceil(usage.cost * nanosPerDollar))
    && typeof usage.prompt_tokens === "number" && usage.prompt_tokens >= 0 && Number.isSafeInteger(usage.prompt_tokens)
    && typeof usage.completion_tokens === "number" && usage.completion_tokens >= 0 && Number.isSafeInteger(usage.completion_tokens);
}

async function getUsage(answer: Completion, generation: string, key: string, send: typeof fetch) {
  if (usable(answer.usage)) return answer.usage;
  const url = new URL("https://openrouter.ai/api/v1/generation");
  url.searchParams.set("id", generation);
  let receiptError: string | undefined;
  for (const delay of [0, 500, 1_000, 2_000]) {
    if (delay) await sleep(delay);
    const receipt = await send(url, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
    if (receipt.ok) {
      receiptError = undefined;
      const { data } = await receipt.json() as { data?: { total_cost?: number; native_tokens_prompt?: number; native_tokens_completion?: number } };
      const usage = { cost: data?.total_cost, prompt_tokens: data?.native_tokens_prompt, completion_tokens: data?.native_tokens_completion };
      if (usable(usage)) return usage;
    } else {
      receiptError = httpMessage("OpenRouter generation lookup", receipt.status, await readError(receipt));
      if (receipt.status !== 404 && receipt.status !== 429 && receipt.status < 500) break;
    }
  }
  throw new Error(`${receiptError ?? "OpenRouter did not report a usable charge"}. The reservation remains in the journal`);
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
  const rule = grammarRule(run);
  for (const [index, { text }] of batch.entries()) {
    const key = hash(text);
    try {
      const value = answers.get(index + 1);
      if (!value) throw new Error("Missing or duplicate answer");
      const dropped: DroppedField[] = [];
      const fields = validate(value, text, run.reference, dropped);
      if (run.grammarBySense) fields.grammar = addGrammarBySense(fields, run.grammarBySense, run.reference.points);
      records.push({ key, annotation: { text, ...fields, by: {
        model: run.model, prompt: run.promptVersion, lexicon: run.lexiconVersion,
        ...(rule ? { grammarRule: rule } : {}),
      } }, ...(dropped.length ? { dropped } : {}) });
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

function grammarRule(run: Run): string | undefined {
  return run.grammarBySense ? `sense@${hash(JSON.stringify(run.grammarBySense))}` : undefined;
}

function fingerprint(run: Run) {
  // Keep the journal keys for the original absent and disabled request forms.
  const reasoning = run.reasoning === undefined ? false : run.reasoning.effort === "none" ? true
    : [run.reasoning.effort, run.reasoning.outputTokens];
  const rule = grammarRule(run);
  return hash(JSON.stringify([run.model, run.provider, run.rates, run.system, run.promptVersion,
    run.inputVersion, run.lexiconVersion, run.batchSize, run.attempts, hash(run.prompt(run.items.slice(0, 1))), responseFormat, reasoning,
    run.items.map(({ text }) => hash(text)),
    ...(run.cache || run.maxInputTokens !== undefined ? [run.cache, run.maxInputTokens] : []),
    ...(rule ? [rule] : [])]));
}

export function auditRun(run: Run, path: string) {
  return auditJournal(path, fingerprint(run));
}

export async function annotate(
  run: Run, options: { budget: number; journal: string; output: string; apiKey: string; signal?: AbortSignal; limits?: RequestLimits }, send = fetch,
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
      const size = Math.max(1, Math.ceil(run.batchSize / 2 ** round));
      for (const batch of batches(run, pending, size, options.limits)) {
        options.signal?.throwIfAborted();
        const call = request(run, batch);
        const batchKeys = batch.map(({ text }) => hash(text));
        // A confirmed HTTP error has no billable completion. Retry it without
        // consuming an annotation attempt; each new request reserves again.
        for (const backoff of [500, 1_000, 2_000, null]) {
          options.signal?.throwIfAborted();
          const id = randomUUID();
          if (!journal.reserve({ kind: "reserve", id, keys: batchKeys, maximum: call.maximum })) {
            stoppedAtBudget = true;
            break rounds;
          }
          const result = await complete(call.body, options.apiKey, send, options.signal);
          if ("httpError" in result) {
            const { status, retryAfter, message } = result.httpError;
            journal.release({ kind: "release", id, status });
            const retryable = status === 429 || (status >= 500 && status <= 599);
            const delay = Math.max(backoff ?? 0, retryAfter);
            const summary = httpMessage("OpenRouter", status, { message });
            if (!retryable || backoff === null || delay > 2_147_483_647) {
              throw new Error(summary);
            }
            console.error(summary);
            await sleep(delay, undefined, { signal: options.signal });
            continue;
          }
          const answer = result.completion;
          const checked = checkAnswers(answer, batch, run);
          if (checked.rejected.length || checked.records.some(({ dropped }) => dropped?.length)) {
            journal.completion({ kind: "completion", id, content: answer.choices?.[0]?.message?.content ?? null });
          }
          if (typeof answer.id !== "string") throw new Error("OpenRouter did not report a generation ID. The reservation remains in the journal");
          const usage = await getUsage(answer, answer.id, options.apiKey, send);
          journal.finish({ kind: "finish", id, generation: answer.id, cost: Math.ceil(usage.cost * nanosPerDollar),
            inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens, finishReason: answer.choices?.[0]?.finish_reason,
            exceededBounds: usage.prompt_tokens > call.inputLimit || usage.completion_tokens > call.body.max_tokens,
            ...checked });
          break;
        }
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
