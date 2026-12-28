import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { annotate, auditRun, estimate, hash, makeBatch, scoreExperiment, validate, verifyRoute,
  type DroppedField, type Fields, type Run, type ScoredFields } from "./index.ts";

const linked = { span: [0, 1], entry: "source/one", sense: 1, reading: "a" } as const;
const fields: Fields = { units: [{ ...linked, span: [0, 1] }], grammar: [{ point: "point", spans: [[0, 1]] }] };
const reference = { entries: new Map([["source/one", { senses: 1, readings: ["a"] }]]), points: new Set(["point"]) };
const run: Run = { model: "model/one", provider: "one", rates: { prompt: 0.000001, completion: 0.000001, request: 0 },
  items: [{ text: "a", hints: 1 }], system: "Annotate.", promptVersion: "1", lexiconVersion: "1", inputVersion: "1",
  reference, prompt: () => "a", batchSize: 1, attempts: 2 };

it("validates Unicode spans and rejects links and readings missing from the reference", () => {
  expect(validate(fields, "𐐀", reference)).toEqual(fields);
  expect(() => validate(fields, "𐐀a", reference)).toThrow("cover the entire text");
  expect(() => validate({ ...fields, units: [{ ...linked, reading: "b" }] }, "a", reference)).toThrow("Reading");
  expect(() => validate({ ...fields, grammar: [{ point: "missing", spans: [[0, 1]] }] }, "a", reference)).toThrow("grammar point");
  expect(validate({ units: [{ span: [0, 1], entry: null, reason: "punctuation" }], grammar: [] }, "."))
    .toEqual({ units: [{ span: [0, 1], reason: "punctuation" }], grammar: [] });
});

it("reserves before sending, journals a rejected reply, and skips a completed record on resume", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "annotate-"));
  const reply = (value: unknown, cost?: number) => new Response(JSON.stringify({ id: "id", usage: { cost, prompt_tokens: 3, completion_tokens: 5 },
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify(value) } }] }));
  const send = vi.fn<typeof fetch>();
  send.mockImplementationOnce(async () => reply({ annotations: [] }, 0.0001));
  send.mockImplementationOnce(async () => reply({ annotations: [{ number: 1, ...fields }] }));
  send.mockImplementationOnce(async () => new Response(null, { status: 404 }));
  send.mockImplementationOnce(async () => new Response(JSON.stringify({ data: {
    total_cost: 0.0001, native_tokens_prompt: 3, native_tokens_completion: 5,
  } })));
  const options = { journal: join(tmp, "work.jsonl"), output: join(tmp, "records.jsonl"), apiKey: "test-key" };
  try {
    const { firstPassCeilingUsd } = estimate(run);
    const paused = await annotate(run, { ...options, budget: firstPassCeilingUsd / 2 }, send);
    expect(paused).toMatchObject({ stoppedAtBudget: true, spentUsd: 0 });
    expect(send).toHaveBeenCalledTimes(0);
    const paid = { ...options, budget: 2 * firstPassCeilingUsd };
    expect(await annotate(run, paid, send)).toMatchObject({ records: 1, spentUsd: 0.0002 });
    const key = hash(run.items[0]!.text);
    const batch = makeBatch({ ...run, texts: new Map([[key, run.items[0]!.text]]),
      prompt: () => run.prompt(run.items) }, "00000000-0000-0000-0000-000000000001", [key]);
    const request = JSON.parse(String(send.mock.calls[0]?.[1]?.body));
    expect({ system: batch.system, user: batch.user }).toEqual({ system: "Annotate.", user: "a" });
    expect(request.messages).toEqual([{ role: "system", content: "Annotate." }, { role: "user", content: "a" }]);
    expect(request.response_format).toEqual({ type: "json_schema", json_schema: { name: "sentence_annotations", strict: true,
      schema: { type: "object", required: ["annotations"], additionalProperties: false,
        properties: { annotations: batch.answerSchema.properties.annotations } } } });
    expect(auditRun(run, options.journal).calls.map(({ rejected }) => rejected)).toEqual([1, 0]);
    expect(await annotate(run, paid, send)).toMatchObject({ records: 1, spentUsd: 0.0002 });
    expect(new URL(String(send.mock.calls[2]?.[0])).pathname).toBe("/api/v1/generation");
    expect(send).toHaveBeenCalledTimes(4);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

it("journals mapped grammar once per occurrence and binds the rule to the run", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "annotate-"));
  const mapped: Run = {
    ...run,
    items: [{ text: "aaaa", hints: 4 }],
    reference: { ...reference, entries: new Map([[linked.entry, { senses: 2, readings: ["a"] }]]) },
    grammarBySense: { [linked.entry]: { 1: "point", 2: "unavailable" } },
  };
  const send = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({
    id: "id", usage: { cost: 0.0001, prompt_tokens: 3, completion_tokens: 5 },
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ annotations: [{
      number: 1,
      units: [1, 2, 1, 3].map((sense, index) => ({ ...linked, sense, span: [index, index + 1] })),
      grammar: [{ point: "point", spans: [[0, 1]] }],
    }] }) } }],
  }));
  const options = { journal: join(tmp, "work.jsonl"), output: join(tmp, "records.jsonl"), apiKey: "test-key",
    budget: estimate(mapped).firstPassCeilingUsd };
  try {
    await expect(annotate(mapped, options, send)).resolves.toMatchObject({ records: 1 });
    const record = auditRun(mapped, options.journal).records.get(hash("aaaa"));
    expect(record?.annotation.grammar).toEqual([
      { point: "point", spans: [[0, 1]] }, { point: "point", spans: [[2, 3]] },
    ]);
    expect(record?.annotation.by.grammarRule).toMatch(/^sense@[0-9a-f]{64}$/u);
    expect(JSON.parse(readFileSync(options.output, "utf8"))).toEqual(record);
    expect(() => auditRun({ ...mapped, grammarBySense: undefined }, options.journal)).toThrow("different run");
    await annotate(mapped, options, send);
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

it("records the full model reported by OpenRouter when the request uses an alias", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "annotate-"));
  const routed = { ...run, model: "openrouter/auto" };
  const send = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({
    id: "id", model: "example/model-v2", usage: { cost: 0.0001, prompt_tokens: 3, completion_tokens: 5 },
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ annotations: [{ number: 1, ...fields }] }) } }],
  }));
  const options = { journal: join(tmp, "work.jsonl"), output: join(tmp, "records.jsonl"), apiKey: "test-key",
    budget: estimate(routed).firstPassCeilingUsd };
  try {
    await annotate(routed, options, send);
    const result = JSON.parse(readFileSync(options.output, "utf8"));
    expect(result.annotation.by).toMatchObject({ model: "example/model-v2", route: "openrouter" });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

it("scores missing and incorrect predictions and reports when two cheap passes agree on an error", () => {
  const first = hash("a");
  const second = hash("b");
  const gold = new Map([[first, fields], [second, fields]]);
  const error = new Map([[first, { ...fields, grammar: [] }]]);
  const outcome = scoreExperiment({ sampleKeys: [first, second], goldKeys: [first, second], reviewers: [gold, gold, gold],
    baseline: gold, annotator: error, cheap: [error, error] });
  expect(outcome.accuracy.annotator.grammar).toEqual({ correct: 0, total: 2 });
  expect(outcome.goldCoverage.annotator).toBe(1);
  expect(outcome.pass).toBeNull();
  expect(outcome.cheapAgreement).toMatchObject({ requested: 2, present: 1, agreedRecords: 1, correctRecordsOnGold: 0 });
  expect(outcome.cheapAgreement.agreedFieldAccuracy.grammar).toEqual({ correct: 0, total: 0 });
  expect(outcome.cheapAgreement.agreedRecordAccuracy.grammar).toEqual({ correct: 0, total: 1 });
});

it("scores majority fields even when each reviewer chose a different sense", () => {
  const key = hash("a");
  const answer = (sense: number): Map<string, Fields> => new Map([[key, { ...fields, units: [{ ...linked, span: [0, 1], sense }] }]]);
  const one = answer(1);
  const two = answer(2);
  const three = answer(3);
  const outcome = scoreExperiment({ sampleKeys: [key], goldKeys: [key], reviewers: [one, two, three],
    baseline: one, annotator: two, cheap: [two, three] });
  expect(outcome.unanimous).toEqual([]);
  expect(outcome.goldFields.sense).toEqual({ items: 0, undecided: 1 });
  expect(outcome.accuracy.annotator.sense).toEqual({ correct: 0, total: 0 });
  expect(outcome.accuracy.annotator.entry).toEqual({ correct: 1, total: 1 });
  expect(outcome.readingWhenEntryMatches.annotator).toEqual({ correct: 1, total: 1, missing: 0 });
  expect(outcome.pass).toBeNull();
});

it("scores majority absence as an extra and counts a missing reading for a matching link", () => {
  const key = hash("a");
  const gold = new Map([[key, fields]]);
  const noGrammar = new Map([[key, { ...fields, grammar: [] }]]);
  const noReading = new Map([[key, { ...fields, units: [{ span: [0, 1] as [number, number], entry: linked.entry, sense: 1 }] }]]);
  const outcome = scoreExperiment({ sampleKeys: [key], goldKeys: [key], reviewers: [noGrammar, gold, noGrammar],
    baseline: noGrammar, annotator: noReading, cheap: [gold, gold] });
  expect(outcome.goldFields.grammar).toEqual({ items: 0, undecided: 0 });
  expect(outcome.accuracy.annotator.grammar).toEqual({ correct: 0, total: 1 });
  expect(outcome.cheapAgreement.agreedFieldAccuracy.grammar).toEqual({ correct: 0, total: 1 });
  expect(outcome.readingWhenEntryMatches.annotator).toEqual({ correct: 0, total: 1, missing: 1 });
});

it("excludes undecided grammar when a reviewer dropped a grammar field", () => {
  const key = hash("a");
  const answer = new Map([[key, fields]]);
  const absent = new Map([[key, { ...fields, grammar: [] }]]);
  const repaired = new Map<string, ScoredFields>([[key, { ...fields, grammar: [], dropped: [{ kind: "grammar" }] }]]);
  const outcome = scoreExperiment({ sampleKeys: [key], goldKeys: [key], reviewers: [answer, absent, repaired],
    baseline: absent, annotator: answer, cheap: [answer, answer] });
  expect(outcome.goldFields.grammar).toEqual({ items: 0, undecided: 1 });
  expect(outcome.accuracy.annotator.grammar).toEqual({ correct: 0, total: 0 });

  const extra = new Map([[key, { ...fields, grammar: [{ point: "extra", spans: [[0, 1] as [number, number]] }] }]]);
  const incomplete = scoreExperiment({ sampleKeys: [key], goldKeys: [key], reviewers: [answer, repaired, repaired],
    baseline: absent, annotator: extra, cheap: [extra, extra] });
  expect(incomplete.goldFields.grammar).toEqual({ items: 0, undecided: 1 });
  expect(incomplete.accuracy.annotator.grammar).toEqual({ correct: 0, total: 0 });
});

it("requires 100 gold items in each field and coverage of the scored gold sentences", () => {
  const keys = Array.from({ length: 100 }, (_, index) => hash(String(index)));
  const gold = new Map(keys.map((key) => [key, fields]));
  const input = { sampleKeys: keys, goldKeys: [...keys, hash("missing")], reviewers: [gold, gold, gold] as const,
    baseline: gold, annotator: gold, cheap: [gold, gold] as const };
  expect(scoreExperiment(input).pass).toBe(true);
  expect(scoreExperiment({ ...input, goldKeys: keys.slice(0, 99) }).pass).toBeNull();
  const incomplete = new Map(gold);
  incomplete.delete(keys[0]!);
  expect(scoreExperiment({ ...input, annotator: incomplete }).pass).toBeNull();
});

it("records an overrun and prevents new calls without losing the recorded charge", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "annotate-"));
  const spend = estimate(run).firstPassCeilingUsd * 2;
  const send = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({ id: "id",
    usage: { cost: spend, prompt_tokens: 3, completion_tokens: 5 }, choices: [] })));
  const options = { journal: join(tmp, "work.jsonl"), output: join(tmp, "records.jsonl"), apiKey: "test-key", budget: spend * 2 };
  try {
    await expect(annotate(run, options, send)).rejects.toThrow("exceeded the reserved cost");
    expect(auditRun(run, options.journal)).toMatchObject({ spentUsd: spend, overruns: 1, unsettledCalls: 0 });
    await expect(annotate(run, options, send)).rejects.toThrow("journal records a provider overrun");
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

it("preflights the planned request sizes against a route with a context limit and no separate output limit", async () => {
  const send = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({ data: { endpoints: [{
    tag: "one", supported_parameters: ["response_format", "structured_outputs", "max_tokens"], context_length: 65_536,
    max_completion_tokens: null, pricing: { prompt: "0.000001", completion: "0.000001" },
  }] } })));
  await expect(verifyRoute(run, undefined, send)).resolves.toMatchObject({ context: 65_536 });
  await expect(verifyRoute({ ...run, reasoning: { effort: "none" } }, undefined, send)).rejects.toThrow("request parameters");
});

it("checks advertised reasoning settings and reports provider refusals", async () => {
  const send = vi.fn<typeof fetch>().mockImplementation(async (url) => String(url).endsWith("/endpoints")
    ? Response.json({ data: { endpoints: [{ tag: "one", supported_parameters: ["response_format",
      "structured_outputs", "max_tokens", "reasoning_effort"], context_length: 65_536, max_completion_tokens: null,
    pricing: { prompt: "0.000001", completion: "0.000001", internal_reasoning: "0.000001" } }] } })
    : Response.json({ data: [{ id: run.model, reasoning: { mandatory: true, supported_efforts: ["low"] } }] }));
  const reasoning: Run = { ...run, reasoning: { effort: "low", outputTokens: 1_024 } };
  await expect(verifyRoute(reasoning, undefined, send)).resolves.toMatchObject({ context: 65_536 });
  await expect(verifyRoute({ ...run, reasoning: { effort: "none" } }, undefined, send)).rejects.toThrow("reasoning effort none");
  await expect(verifyRoute({ ...reasoning, reasoning: { effort: "minimal", outputTokens: 512 } }, undefined, send))
    .rejects.toThrow("reasoning effort minimal");
  const tmp = mkdtempSync(join(tmpdir(), "annotate-"));
  const options = { journal: join(tmp, "work.jsonl"), output: join(tmp, "records.jsonl"), apiKey: "test-key",
    budget: estimate(reasoning).firstPassCeilingUsd };
  try {
    const refusal = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ error: { code: 400,
      message: "Provider refused the request", metadata: { raw: "Reasoning is mandatory" } } }, { status: 400 }));
    await expect(annotate(reasoning, { ...options, budget: estimate(run).firstPassCeilingUsd }, refusal))
      .resolves.toMatchObject({ stoppedAtBudget: true });
    expect(refusal).not.toHaveBeenCalled();
    await expect(annotate(reasoning, options, refusal)).rejects.toThrow("Reasoning is mandatory");
    expect(estimate(reasoning).outputTokens).toBe(estimate(run).outputTokens + 1_024);
    expect(JSON.parse(String(refusal.mock.calls[0]?.[1]?.body))).toMatchObject({ reasoning: { effort: "low" }, max_tokens: 1_536 });
    expect(auditRun(reasoning, options.journal)).toMatchObject({ releasedCalls: 1, unsettledCalls: 0 });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

it("checks default reasoning prices and permits explicitly disabling optional reasoning", async () => {
  const send: typeof fetch = async () => Response.json({ data: { endpoints: [{ tag: "one",
    supported_parameters: ["response_format", "structured_outputs", "max_tokens", "reasoning"],
    context_length: 65_536, max_completion_tokens: null, reasoning: { mandatory: false, supported_efforts: ["low"] },
    pricing: { prompt: "0.000001", completion: "0.000001", internal_reasoning: "0.000002" },
  }] } });
  await expect(verifyRoute(run, undefined, send)).rejects.toThrow("internal_reasoning price");
  await expect(verifyRoute({ ...run, reasoning: { effort: "none" } }, undefined, send))
    .resolves.toMatchObject({ context: 65_536 });
});

it("estimates a long prompt and requires rates that cover its pricing tier", async () => {
  const long = { ...run, prompt: () => "word ".repeat(24_000) };
  const send = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({ data: { endpoints: [{
    tag: "one", supported_parameters: ["response_format", "structured_outputs", "max_tokens"], context_length: 256_000,
    max_completion_tokens: null, pricing: { prompt: "0.000001", completion: "0.000001",
      overrides: [{ min_prompt_tokens: 100_000, prompt: "0.000002" }] },
  }] } })));
  expect(estimate(long)).toMatchObject({ sentences: 1, calls: 1 });
  await expect(verifyRoute(long, undefined, send)).rejects.toThrow("prompt price exceeds the pinned rate");
  await expect(verifyRoute({ ...long, rates: { ...long.rates, prompt: 0.000002 } }, undefined, send))
    .resolves.toMatchObject({ context: 256_000 });
  await expect(verifyRoute({ ...run, maxInputTokens: 99_999 }, undefined, send))
    .resolves.toMatchObject({ context: 256_000 });
  expect(() => estimate({ ...long, maxInputTokens: 99_999 })).toThrow("One sentence exceeds");
});

it("prices a cold cache and marks only the system message for caching", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "annotate-"));
  const cached: Run = { ...run, items: [...run.items, { text: "b", hints: 1 }], system: "Shared context. ".repeat(1024),
    cache: { read: 0.0000001, write: 0.00000025, writeSurcharge: true } };
  const withoutCache = estimate({ ...cached, cache: undefined });
  const withCache = estimate(cached);
  expect(withCache.estimatedUsd).toBeGreaterThan(withoutCache.estimatedUsd);
  expect(withCache.warmCacheEstimatedUsd).toBeLessThan(withoutCache.estimatedUsd);
  expect(withCache.firstPassCeilingUsd).toBeGreaterThan(withoutCache.firstPassCeilingUsd);
  const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 400 }));
  try {
    await expect(annotate(cached, { budget: withCache.firstPassCeilingUsd, journal: join(tmp, "work.jsonl"),
      output: join(tmp, "records.jsonl"), apiKey: "test-key" }, send)).rejects.toThrow("HTTP 400");
    expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body)).messages).toEqual([
      { role: "system", content: [{ type: "text", text: cached.system, cache_control: { type: "ephemeral" } }] },
      { role: "user", content: "a" },
    ]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

it("checks implicit cache support and the published cache prices", async () => {
  const cached = { ...run, cache: { read: 0.0000001 } };
  const send = (supported: boolean, read: string, write?: string): typeof fetch => async () => Response.json({ data: { endpoints: [{
    tag: "one", supported_parameters: ["response_format", "structured_outputs", "max_tokens"], context_length: 65_536,
    max_completion_tokens: null, supports_implicit_caching: supported,
    pricing: { prompt: "0.000001", completion: "0.000001", input_cache_read: read, input_cache_write: write },
  }] } });
  await expect(verifyRoute(cached, undefined, send(true, "0.0000001"))).resolves.toMatchObject({ context: 65_536 });
  await expect(verifyRoute(cached, undefined, send(false, "0.0000001"))).rejects.toThrow("implicit caching");
  await expect(verifyRoute(cached, undefined, send(true, "0.0000002"))).rejects.toThrow("input_cache_read price");
  const explicit = { ...cached, cache: { ...cached.cache, write: 0.00000025, writeSurcharge: true } };
  await expect(verifyRoute(explicit, undefined, send(false, "0.0000001", "0.0000003")))
    .rejects.toThrow("input_cache_write price");
});

it("retains valid fields, counts repairs in the journal and scores them as misses", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "annotate-"));
  const key = hash("a");
  const content = JSON.stringify({ annotations: [{ number: 1,
    units: [{ ...linked, reading: "invalid", sense: 2, reason: "name" }],
    grammar: [...fields.grammar, { point: "unknown", spans: [[0, 1]] }],
  }] });
  const send = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ id: "id",
    usage: { cost: 0.0001, prompt_tokens: 3, completion_tokens: 5 },
    choices: [{ finish_reason: "stop", message: { content } }],
  }));
  const options = { journal: join(tmp, "work.jsonl"), output: join(tmp, "records.jsonl"), apiKey: "test-key", budget: 1 };
  try {
    expect(await annotate(run, options, send)).toMatchObject({ records: 1 });
    const audit = auditRun(run, options.journal);
    expect(audit).toMatchObject({ firstPassAttempted: 1, firstPassAccepted: 1,
      droppedFields: { reading: 1, sense: 1, grammar: 1, reason: 1 } });
    const record = audit.records.get(key)!;
    expect(record.annotation.units).toEqual([{ entry: linked.entry, span: [0, 1] }]);
    expect(record.annotation.grammar).toEqual(fields.grammar);
    expect(readFileSync(options.journal, "utf8")).toContain(JSON.stringify({ content }).slice(1, -1));
    const gold = new Map([[key, fields]]);
    const repaired = new Map([[key, { ...record.annotation, dropped: record.dropped }]]);
    const scores = scoreExperiment({ sampleKeys: [key], goldKeys: [key], reviewers: [gold, gold, gold],
      baseline: gold, annotator: repaired, cheap: [repaired, repaired] });
    expect(scores.accuracy.annotator).toMatchObject({ entry: { correct: 1, total: 1 },
      sense: { correct: 0, total: 1 }, reading: { correct: 0, total: 1 }, grammar: { correct: 1, total: 2 } });
    expect(scores.cheapAgreement.compared.sense).toEqual({ correct: 0, total: 1 });
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

it("rejects bad tiling and unknown entries even when field repair is enabled", () => {
  const dropped: DroppedField[] = [];
  expect(() => validate(fields, "ab", reference, dropped)).toThrow("cover the entire text");
  expect(() => validate({ ...fields, units: [{ ...linked, entry: "missing" }] }, "a", reference, dropped))
    .toThrow("Entry does not exist");
});

it("releases 429 and 503 reservations and retries without consuming annotation attempts", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "annotate-"));
  const probe = { ...run, attempts: 1 };
  const send = vi.fn<typeof fetch>()
    .mockImplementationOnce(async () => new Response(null, { status: 429, headers: { "Retry-After": "1" } }))
    .mockImplementationOnce(async () => Response.json({ error: { code: 503, message: "Unavailable" } }, { status: 503 }))
    .mockImplementationOnce(async () => Response.json({ id: "id",
      usage: { cost: 0.0001, prompt_tokens: 3, completion_tokens: 5 },
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ annotations: [{ number: 1, ...fields }] }) } }],
    }));
  const options = { journal: join(tmp, "work.jsonl"), output: join(tmp, "records.jsonl"), apiKey: "test-key",
    budget: estimate(probe).firstPassCeilingUsd };
  try {
    const start = Date.now();
    expect(await annotate(probe, options, send)).toMatchObject({ records: 1, spentUsd: 0.0001, pendingUsd: 0 });
    expect(Date.now() - start).toBeGreaterThanOrEqual(1_950);
    expect(auditRun(probe, options.journal)).toMatchObject({ firstPassAttempted: 1, firstPassAccepted: 1,
      releasedCalls: 2, unsettledCalls: 0 });
    expect(send).toHaveBeenCalledTimes(3);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

it("keeps the reservation when a failed HTTP response carries generation data", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "annotate-"));
  const send = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ id: "id" }, { status: 502 }));
  const options = { journal: join(tmp, "work.jsonl"), output: join(tmp, "records.jsonl"), apiKey: "test-key", budget: 1 };
  try {
    await expect(annotate(run, options, send)).rejects.toThrow("generation may exist");
    expect(auditRun(run, options.journal)).toMatchObject({ unsettledCalls: 1, releasedCalls: 0 });
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

it("keeps an ambiguous gateway error reserved and excludes a later completion from first-pass acceptance", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "annotate-"));
  const send = vi.fn<typeof fetch>()
    .mockImplementationOnce(async () => new Response("Gateway timeout", { status: 504 }))
    .mockImplementationOnce(async () => Response.json({ id: "id", status: "complete",
      usage: { cost: 0.0001, prompt_tokens: 3, completion_tokens: 5 },
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ annotations: [{ number: 1, ...fields }] }) } }],
    }));
  const options = { journal: join(tmp, "work.jsonl"), output: join(tmp, "records.jsonl"), apiKey: "test-key", budget: 1 };
  try {
    await expect(annotate(run, options, send)).rejects.toThrow("reservation remains");
    expect(send).toHaveBeenCalledTimes(1);
    expect(await annotate(run, options, send)).toMatchObject({ records: 1 });
    expect(auditRun(run, options.journal)).toMatchObject({ unsettledCalls: 1, releasedCalls: 0,
      firstPassAttempted: 0, firstPassAccepted: 0 });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

it("includes rejection-rate retries in full estimates but omits them for a one-attempt probe", () => {
  const plan = { ...run, rejectionRate: 0.1, attempts: 3 };
  const full = estimate(plan);
  expect(full.retrySentencesPerRound).toBe(1);
  expect(full.retryEstimatedUsd).toBeCloseTo(2 * full.estimatedUsd, 10);
  expect(full.withRetriesEstimatedUsd).toBeCloseTo(3 * full.estimatedUsd, 10);
  expect(estimate({ ...plan, attempts: 1 })).toMatchObject({ retrySentencesPerRound: 0, retryEstimatedUsd: 0 });
});
