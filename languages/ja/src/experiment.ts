import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { annotate, auditRun, compareSpans, estimate, fieldNames, goldSummary, hash, passesBaseline, scoreAgainstGold,
  scoreExperiment, validate, verifyRoute, writeRecords,
  type Fields, type Run, type ScoredFields, type Span } from "@jargon/annotate";
import { prepare, withGrammarInstructions, type Input, type Lexeme, type Point, type Sample } from "./annotation.ts";
import { addParticlePoints, normalizeReadings, validateParticlePoints, type ParticlePoints } from "./scoring.ts";

const runNames = ["gold-1", "gold-2", "gold-3", "annotator", "cheap-1", "cheap-2"] as const;
type RunName = typeof runNames[number];
type Model = Pick<Run, "model" | "provider" | "rates" | "batchSize" | "attempts" | "reasoning" | "cache" | "maxInputTokens" | "rejectionRate">;
type Plan = Record<RunName, Model & { disableReasoning?: boolean }>;

const { values } = parseArgs({ options: {
  input: { type: "string" }, plan: { type: "string" }, run: { type: "string" },
  limit: { type: "string" }, "probe-results": { type: "string" },
  estimate: { type: "boolean" }, budget: { type: "string" }, status: { type: "boolean" },
  report: { type: "boolean" }, baseline: { type: "string" }, out: { type: "string" },
  "grammar-followup": { type: "boolean" }, "followup-results": { type: "string" },
  "particle-points": { type: "string" },
} });

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function loadBaseline(path: string, texts: Map<string, string>) {
  const baseline = new Map<string, Fields>();
  for (const [index, line] of readFileSync(path, "utf8").split("\n").entries()) {
    if (!line.trim()) continue;
    try {
      const { key, text, units, grammar } = JSON.parse(line) as Fields & { key: string; text: string };
      if (!texts.has(key) || texts.get(key) !== text || baseline.has(key)) throw new Error("Invalid or duplicate sentence key");
      baseline.set(key, validate({ units, grammar }, text));
    } catch (error) {
      throw new Error(`Baseline line ${index + 1}: ${error instanceof Error ? error.message : "Invalid record"}`);
    }
  }
  return baseline;
}

async function main() {
  if (!values.input || !values.plan) throw new Error("Pass --input and --plan");
  if ([values.estimate, values.status, values.report, values.budget !== undefined].filter(Boolean).length !== 1) {
    throw new Error("Choose exactly one of --estimate, --budget, --status or --report");
  }
  if (values.report && (!values.baseline || values.run)) throw new Error("--report requires --baseline and all six runs");
  const probeResults = values["probe-results"];
  if (probeResults !== undefined && (!probeResults || !values.estimate || values.limit === undefined)) {
    throw new Error("--probe-results requires --estimate and --limit");
  }
  if (values.report && values.limit !== undefined) throw new Error("--report requires the full sample");
  const followupResults = values["followup-results"];
  const particlePoints = values["particle-points"];
  if (!values.report && (followupResults !== undefined || particlePoints !== undefined)) {
    throw new Error("--followup-results and --particle-points require --report");
  }
  if (values["grammar-followup"] && (values.run !== "annotator" || values.limit !== undefined)) {
    throw new Error("--grammar-followup requires --run annotator and the full gold sample");
  }
  const inputBytes = readFileSync(values.input);
  const input = JSON.parse(inputBytes.toString()) as Input;
  const plan = JSON.parse(readFileSync(values.plan, "utf8")) as Plan;
  for (const name of runNames) {
    const model = plan[name];
    if (!model || !/^\S+\/\S+$/u.test(model.model) || !model.provider || !model.rates) {
      throw new Error(`Missing model, provider or rates for ${name}`);
    }
  }
  const vendors = new Set(runNames.slice(0, 3).map((name) => plan[name].model.split("/")[0]));
  if (vendors.size !== 3) throw new Error("Gold annotators must come from three model vendors");

  const samples = new Map(input.samples.map((sample) => [hash(sample.text), sample]));
  const texts = new Map(Array.from(samples, ([key, sample]) => [key, sample.text]));
  if (texts.size !== input.samples.length || !input.samples.length) throw new Error("Expected distinct sample sentences");
  const goldSamples = input.samples.filter(({ gold }) => gold);
  if (!goldSamples.length) throw new Error("Expected a gold sample");
  const limit = values.limit === undefined ? undefined : Number(values.limit);
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1 || limit > samples.size)) {
    throw new Error("--limit must be a positive integer no greater than the sample size");
  }
  const prepared = prepare(input, input.samples);
  const goldTexts = new Set(goldSamples.map(({ text }) => text));
  const goldItems = prepared.items.filter(({ text }) => goldTexts.has(text));
  const inputVersion = hash(inputBytes);
  const asProbe = (run: Run): Run => ({ ...run, items: prepared.items.slice(0, limit), attempts: 1, rejectionRate: 0 });
  const runs = new Map<RunName, Run>(runNames.map((name) => {
    const { model, provider, rates, batchSize, attempts, cache, maxInputTokens, rejectionRate } = plan[name];
    const reasoning = plan[name].reasoning ?? (plan[name].disableReasoning === true ? { effort: "none" as const } : undefined);
    const run = { ...prepared, model, provider, rates, batchSize, attempts, reasoning, cache, maxInputTokens,
      rejectionRate, inputVersion, items: name.startsWith("gold-") ? goldItems : prepared.items };
    return [name, limit !== undefined && !probeResults ? asProbe(run) : run];
  }));
  const chosen = values.run;
  if (chosen !== undefined && !isRunName(chosen)) throw new Error(`Unknown run ${chosen}`);
  const selected: readonly RunName[] = chosen ? [chosen] : runNames;
  const makeFollowup = (): Run => ({
    ...runs.get("annotator")!, ...withGrammarInstructions(prepared), items: goldItems,
  });
  if (values["grammar-followup"]) runs.set("annotator", makeFollowup());

  if (values.estimate) {
    const inputCounts = new Map<string, number>();
    console.log(json(selected.map((name) => {
      const run = runs.get(name)!;
      if (!probeResults) return { run: name, ...estimate(run, inputCounts) };
      const probe = asProbe(run);
      const result = auditRun(probe, join(probeResults, `${name}.journal.jsonl`));
      const requested = probe.items.length;
      if (result.firstPassAttempted !== requested || result.unsettledCalls || result.overruns) {
        throw new Error(`Probe is incomplete or has unsettled charges or an overrun for ${name}`);
      }
      const rejectionRate = (requested - result.firstPassAccepted) / requested;
      const full = estimate({ ...run, rejectionRate }, inputCounts);
      const plannedProbe = estimate(probe, inputCounts);
      const outputTokens = result.calls.reduce((sum, call) => sum + call.outputTokens, 0);
      const projectedFirstPassUsd = full.estimatedUsd * result.spentUsd / plannedProbe.estimatedUsd;
      return { run: name, ...full,
        probe: { requested, firstPassAccepted: result.firstPassAccepted, spentUsd: result.spentUsd, outputTokens,
          projectedFirstPassOutputTokens: Math.ceil(full.outputTokens * outputTokens / plannedProbe.outputTokens),
          projectedFirstPassUsd, projectedWithColdRetriesUsd: projectedFirstPassUsd + full.retryEstimatedUsd } };
    })));
    return;
  }
  const out = values.out;
  if (!out) throw new Error("Pass --out for journals and records");
  if (followupResults && resolve(followupResults) === resolve(out)) {
    throw new Error("--followup-results must be separate from --out");
  }
  const audit = (name: RunName) => auditRun(runs.get(name)!, join(out, `${name}.journal.jsonl`));
  const describe = (name: RunName, run = runs.get(name)!, result = audit(name), includeReservations = true) => {
    const { records, calls, spentUsd, unsettledCalls, reservedUsd, started, overruns,
      firstPassAttempted, firstPassAccepted, droppedFields, releasedCalls } = result;
    return { run: name, model: run.model, requested: run.items.length, records: records.size,
      started, calls: calls.length, spentUsd, outputTokens: calls.reduce((sum, call) => sum + call.outputTokens, 0),
      unsettledCalls, overruns, releasedCalls, firstPassAttempted,
      firstPassAccepted, droppedFields, ...(includeReservations ? { reservedUsd } : {}) };
  };

  if (values.status) {
    console.log(json(selected.map((name) => describe(name))));
    return;
  }
  if (values.report) {
    const audits = new Map(runNames.map((name) => [name, audit(name)]));
    const records = ({ records }: ReturnType<typeof auditRun>) => new Map<string, ScoredFields>(
      Array.from(records, ([key, row]) => [key, { ...row.annotation, ...(row.dropped ? { dropped: row.dropped } : {}) }]),
    );
    const normalized = (fields: ReadonlyMap<string, ScoredFields>) => new Map(
      Array.from(fields, ([key, record]) => [key, normalizeReadings(texts.get(key)!, record)]),
    );
    const get = (name: RunName) => records(audits.get(name)!);
    const reviewers = [get("gold-1"), get("gold-2"), get("gold-3")] as const;
    const initial = {
      baseline: normalized(loadBaseline(values.baseline!, texts)),
      annotator: normalized(get("annotator")),
      cheap1: normalized(get("cheap-1")),
      cheap2: normalized(get("cheap-2")),
    };
    const goldKeys = goldSamples.map(({ text }) => hash(text)).sort();
    const { gold, unanimous, disputes, ...scores } = scoreExperiment({
      sampleKeys: [...texts.keys()], goldKeys,
      reviewers: [normalized(reviewers[0]), normalized(reviewers[1]), normalized(reviewers[2])],
      unanimousReviewers: [...reviewers],
      baseline: initial.baseline, annotator: initial.annotator, cheap: [initial.cheap1, initial.cheap2],
    });
    const variants: Record<string, ReadonlyMap<string, ScoredFields>> = { ...initial };
    if (particlePoints) {
      const points = JSON.parse(readFileSync(particlePoints, "utf8")) as ParticlePoints;
      validateParticlePoints(points, prepared.reference);
      variants.particleLinks = new Map(Array.from(initial.annotator, ([key, fields]) => [key, addParticlePoints(fields, points)]));
    }
    const next = followupResults ? makeFollowup() : undefined;
    const followup = next && auditRun(next, join(followupResults!, "annotator.journal.jsonl"));
    if (followup && next) {
      if (!followup.records.size) throw new Error("The follow-up journal has no records");
      variants.grammarPrompt = normalized(records(followup));
    }
    const split = Math.ceil(goldKeys.length / 2);
    const developmentKeys = goldKeys.slice(0, split);
    const development = new Set(developmentKeys);
    const scoreSplit = (keys: string[]) => {
      const goldFields = goldSummary(gold, keys);
      const results = Object.fromEntries(Object.entries(variants).map(([name, answers]) =>
        [name, scoreAgainstGold(gold, keys, answers)]));
      const baseline = results.baseline!;
      const scored = keys.filter((key) => gold.has(key)).length;
      return {
        sentences: keys.length, scored, goldFields, results, pass: passesBaseline(results.annotator!, baseline, goldFields, scored),
        ...(results.grammarPrompt ? { followupPass: passesBaseline(results.grammarPrompt, baseline, goldFields, scored) } : {}),
      };
    };
    const evidence = runNames.map((name) => {
      const status = describe(name, runs.get(name)!, audits.get(name)!, false);
      return { ...status, projection247498Usd: status.records === status.requested && status.unsettledCalls === 0 && status.overruns === 0
        ? status.spentUsd * 247_498 / status.requested : null };
    });
    const report = { dataset: input.dataset, inputHash: inputVersion, counts: input.counts, sources: input.sources,
      goldScope: "Two of three models per field position. Chosen after observing the initial results.",
      goldCandidates: goldSamples.length, gold: gold.size, unanimousRecords: unanimous.length,
      disputes: disputes.length, ...scores, allGold: scoreSplit(goldKeys), development: scoreSplit(developmentKeys),
      heldOut: scoreSplit(goldKeys.slice(split)), runs: evidence,
      ...(followup && next ? { followup: { ...describe("annotator", next, followup), prompt: next.promptVersion } } : {}),
      spentUsd: evidence.reduce((sum, run) => sum + run.spentUsd, followup?.spentUsd ?? 0) };
    writeRecords(join(out, "attribution.jsonl"), input.samples.map(({ text, corpus, sourceRef, license, author, translations }) =>
      ({ key: hash(text), corpus, sourceRef, license, author, translations })));
    writeRecords(join(out, "gold.jsonl"), Array.from(gold, ([key, { fields, grammarAbsenceKnown }]) => ({
      key, text: texts.get(key), split: development.has(key) ? "development" : "held-out",
      grammarAbsenceKnown,
      fields: Object.fromEntries(fieldNames.map((field) => [field, [...fields[field]].filter(([, value]) => value !== undefined)])),
      answers: reviewers.map((reviewer) => reviewer.get(key)),
    })));
    const callRows = (run: string, model: string, { calls, unsettledCalls }: ReturnType<typeof auditRun>) => [
      ...calls.map((call) => ({ run, model, settled: true, ...call })),
      ...Array.from({ length: unsettledCalls }, () => ({ run, model, settled: false })),
    ];
    writeRecords(join(out, "calls.jsonl"), [
      ...runNames.flatMap((name) => callRows(name, plan[name].model, audits.get(name)!)),
      ...(followup && next ? callRows("annotator-grammar", next.model, followup) : []),
    ]);
    const lexicon = new Map(input.lexicon.map((word) => [word.entry, word]));
    const points = new Map(input.grammar.map((point) => [point.slug, point]));
    const reviewKeys = followup && goldKeys.every((key) => followup.records.has(key)) ? goldKeys : developmentKeys;
    const reviewSet = new Set(reviewKeys);
    writeReview(join(out, "gold-review.md"), disputes.filter((key) => reviewSet.has(key)),
      unanimous.filter((key) => reviewSet.has(key)).slice(0, 50), reviewers, samples, lexicon, points);
    writeSpotChecks(join(out, "gold-spot-check.md"), gold, reviewKeys, samples, lexicon, points);
    writeFileSync(join(out, "report.json"), json(report) + "\n");
    console.log(json(report));
    return;
  }

  if (!chosen || !values.budget?.trim()) throw new Error("Paid runs require --run and a positive --budget");
  if (values["grammar-followup"]) audit(chosen);
  const stop = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort(new Error(`Received ${signal}`)));
  try {
    const budget = Number(values.budget);
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey || !Number.isFinite(budget) || budget <= 0) throw new Error("Paid runs require an API key and a positive budget");
    const run = runs.get(chosen)!;
    const limits = await verifyRoute(run, stop.signal);
    const result = await annotate(run, { budget, journal: join(out, `${chosen}.journal.jsonl`),
      output: join(out, `${chosen}.jsonl`), apiKey, signal: stop.signal, limits });
    console.log(json(result));
    if (result.records < result.requested) process.exitCode = 2;
  } finally {
    console.log(json({ journal: describe(chosen) }));
  }
}

function isRunName(name: string): name is RunName {
  return runNames.some((run) => run === name);
}

function writeReview(
  path: string, disputes: string[], checks: string[], reviewers: readonly Map<string, ScoredFields>[],
  samples: Map<string, Sample>, lexicon: Map<string, Lexeme>, grammar: Map<string, Point>,
) {
  const lines = ["# Gold review", "", "Offsets count Unicode code points from zero. End offsets are exclusive."];
  for (const [title, keys] of [["Disagreements and missing answers", disputes], ["Sample of agreed answers", checks]] as const) {
    lines.push("", `## ${title}`);
    for (const key of keys) {
      const sample = samples.get(key)!;
      lines.push("", `### ${key.slice(0, 12)}`, "", "```text", sample.text,
        `Source ${sample.corpus}/${sample.sourceRef}, ${sample.license}${sample.author ? `, ${sample.author}` : ""}`,
        ...sample.translations.map(({ text, source, ref, author, license }) =>
          `${text} (${source}/${ref}, ${license}${author ? `, ${author}` : ""})`), "```");
      const answers = reviewers.map((model) => model.get(key));
      const summaries = new Map<string, number[]>();
      for (const [i, answer] of answers.entries()) {
        const chars = [...sample.text];
        const at = ([start, end]: [number, number]) => `[${start},${end}] ${JSON.stringify(chars.slice(start, end).join(""))}`;
        const fields = answer ? [
          "Words  " + answer.units.map((unit) => {
            if (!("entry" in unit)) return `${at(unit.span)} ${unit.reason}`;
            const word = lexicon.get(unit.entry);
            const sense = unit.sense && word?.senses[unit.sense - 1];
            return [at(unit.span), word?.forms[0] ?? word?.readings[0], unit.reading,
              sense ? sense.glosses.join(", ") : undefined, `(${unit.entry}${unit.sense ? ` #${unit.sense}` : ""})`].filter(Boolean).join(" ");
          }).join(" · "),
          "Grammar  " + (answer.grammar.map(({ point, spans }) =>
            `${grammar.get(point)?.pattern ?? point} ${spans.map(at).join(" + ")}`).join(" · ") || "none"),
          ...(answer.dropped ? [`Dropped fields  ${JSON.stringify(answer.dropped)}`] : []),
        ].join("\n") : "Missing answer";
        const same = summaries.get(fields) ?? [];
        same.push(i + 1);
        summaries.set(fields, same);
      }
      for (const [fields, models] of summaries) {
        lines.push("", models.map((i) => `\`gold-${i}\``).join(", "), "", "```text", fields, "```");
      }
    }
  }
  writeFileSync(path, lines.join("\n") + "\n");
}

function writeSpotChecks(
  path: string, gold: ReturnType<typeof scoreExperiment>["gold"], keys: string[],
  samples: Map<string, Sample>, lexicon: Map<string, Lexeme>, grammar: Map<string, Point>,
) {
  const lines = ["# Per-field gold spot check", "",
    "Each shown value has two votes. Offsets count Unicode code points from zero. End offsets are exclusive."];
  for (const key of keys.filter((key) => gold.get(key)?.fields.segmentation.size).slice(0, 50)) {
    const sample = samples.get(key)!;
    const { fields } = gold.get(key)!;
    const chars = [...sample.text];
    const at = ([start, end]: Span) => `[${start},${end}] ${JSON.stringify(chars.slice(start, end).join(""))}`;
    const spans = [...fields.segmentation].flatMap(([span, value]) => value ? [JSON.parse(span) as Span] : [])
      .sort(compareSpans);
    lines.push("", `## ${key.slice(0, 12)}`, "", "```text", sample.text,
      `Source ${sample.corpus}/${sample.sourceRef}, ${sample.license}`);
    for (const span of spans) {
      const position = JSON.stringify(span);
      const entry = fields.entry.get(position);
      const sense = fields.sense.get(position);
      const reading = fields.reading.get(position);
      const word = entry ? lexicon.get(entry) : undefined;
      const number = sense ? (JSON.parse(sense) as [string, number | null])[1] : null;
      const gloss = number ? word?.senses[number - 1]?.glosses[0] : undefined;
      lines.push([at(span), word?.forms[0] ?? word?.readings[0], entry, gloss,
        reading ? (JSON.parse(reading) as [string, string])[1] : undefined].filter(Boolean).join(" "));
    }
    for (const value of fields.grammar.values()) {
      if (!value) continue;
      const [point, spans] = JSON.parse(value) as [string, Span[]];
      lines.push(`Grammar  ${grammar.get(point)?.pattern ?? point} ${spans.map(at).join(" + ")}`);
    }
    lines.push("```");
  }
  writeFileSync(path, lines.join("\n") + "\n");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
