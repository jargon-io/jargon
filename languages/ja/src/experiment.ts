import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { annotate, auditRun, estimate, hash, scoreExperiment, validate, verifyRoute, writeRecords,
  type Fields, type Run, type ScoredFields } from "@jargon/annotate";
import { prepare, type Input, type Lexeme, type Point, type Sample } from "./annotation.ts";

const runNames = ["gold-1", "gold-2", "gold-3", "annotator", "cheap-1", "cheap-2"] as const;
type RunName = typeof runNames[number];
type Model = Pick<Run, "model" | "provider" | "rates" | "batchSize" | "attempts" | "reasoning" | "cache" | "maxInputTokens" | "rejectionRate">;
type Plan = Record<RunName, Model & { disableReasoning?: boolean }>;

const { values } = parseArgs({ options: {
  input: { type: "string" }, plan: { type: "string" }, run: { type: "string" },
  limit: { type: "string" }, "probe-results": { type: "string" },
  estimate: { type: "boolean" }, budget: { type: "string" }, status: { type: "boolean" },
  report: { type: "boolean" }, baseline: { type: "string" }, out: { type: "string" },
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
  const audit = (name: RunName) => auditRun(runs.get(name)!, join(out, `${name}.journal.jsonl`));
  const describe = (name: RunName, includeReservations = true) => {
    const { records, calls, spentUsd, unsettledCalls, reservedUsd, started, overruns,
      firstPassAttempted, firstPassAccepted, droppedFields, releasedCalls } = audit(name);
    return { run: name, model: plan[name].model, requested: runs.get(name)!.items.length, records: records.size,
      started, calls: calls.length, spentUsd, outputTokens: calls.reduce((sum, call) => sum + call.outputTokens, 0),
      unsettledCalls, overruns, releasedCalls, firstPassAttempted,
      firstPassAccepted, droppedFields, ...(includeReservations ? { reservedUsd } : {}) };
  };

  if (values.status) {
    console.log(json(selected.map((name) => describe(name))));
    return;
  }
  if (values.report) {
    const get = (name: RunName) => new Map<string, ScoredFields>(
      Array.from(audit(name).records, ([key, row]) => [key, { ...row.annotation, ...(row.dropped ? { dropped: row.dropped } : {}) }]),
    );
    const reviewers = [get("gold-1"), get("gold-2"), get("gold-3")] as const;
    const { gold, disputes, ...scores } = scoreExperiment({
      sampleKeys: [...texts.keys()], goldKeys: goldSamples.map(({ text }) => hash(text)), reviewers: [...reviewers],
      baseline: loadBaseline(values.baseline!, texts), annotator: get("annotator"), cheap: [get("cheap-1"), get("cheap-2")],
    });
    const evidence = runNames.map((name) => {
      const status = describe(name, false);
      return { ...status, projection247498Usd: status.records === status.requested && status.unsettledCalls === 0 && status.overruns === 0
        ? status.spentUsd * 247_498 / status.requested : null };
    });
    const report = { dataset: input.dataset, inputHash: inputVersion, counts: input.counts, sources: input.sources,
      goldScope: "unanimous subset", goldCandidates: goldSamples.length, gold: gold.size,
      disputes: disputes.length, ...scores, runs: evidence, spentUsd: evidence.reduce((sum, run) => sum + run.spentUsd, 0) };
    writeRecords(join(out, "attribution.jsonl"), input.samples.map(({ text, corpus, sourceRef, license, author, translations }) =>
      ({ key: hash(text), corpus, sourceRef, license, author, translations })));
    writeRecords(join(out, "gold.jsonl"), Array.from(gold.keys(), (key) => ({
      key, text: texts.get(key), answers: reviewers.map((reviewer) => reviewer.get(key)),
    })));
    writeRecords(join(out, "calls.jsonl"), runNames.flatMap((name) => {
      const { calls, unsettledCalls } = audit(name);
      const run = { run: name, model: plan[name].model };
      return [...calls.map((call) => ({ ...run, settled: true, ...call })),
        ...Array.from({ length: unsettledCalls }, () => ({ ...run, settled: false }))];
    }));
    writeReview(join(out, "gold-review.md"), disputes, [...gold.keys()].sort().slice(0, 50), reviewers, samples,
      new Map(input.lexicon.map((word) => [word.entry, word])), new Map(input.grammar.map((point) => [point.slug, point])));
    writeFileSync(join(out, "report.json"), json(report) + "\n");
    console.log(json(report));
    return;
  }

  if (!chosen || !values.budget?.trim()) throw new Error("Paid runs require --run and a positive --budget");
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

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
