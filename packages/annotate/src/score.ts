import { compareSpans, type DroppedField, type Fields, type Grammar } from "./record.ts";

export const fieldNames = ["segmentation", "entry", "sense", "reading", "grammar"] as const;
export type Field = typeof fieldNames[number];
export type Comparison = Record<Field, { correct: number; total: number }>;

function grammarKey({ point, spans }: Grammar): string {
  return JSON.stringify([point, [...spans].sort(compareSpans)]);
}

export type ScoredFields = Fields & { dropped?: readonly DroppedField[] };

function matches(annotation: ScoredFields): Record<Field, string[]> {
  const values = {
    segmentation: annotation.units.map(({ span }) => JSON.stringify(span)),
    entry: annotation.units.flatMap((unit) => "entry" in unit ? [JSON.stringify([unit.span, unit.entry])] : []),
    sense: annotation.units.flatMap((unit) => "entry" in unit ? [JSON.stringify([unit.span, unit.entry, unit.sense ?? null])] : []),
    reading: annotation.units.flatMap((unit) => "entry" in unit && unit.reading ? [JSON.stringify([unit.span, unit.entry, unit.reading])] : []),
    grammar: annotation.grammar.map(grammarKey),
  };
  for (const field of annotation.dropped ?? []) {
    if (field.kind === "sense" || field.kind === "reading") {
      const span = JSON.stringify(field.span);
      values[field.kind] = values[field.kind].filter((value) => !value.startsWith(`[${span},`));
      values[field.kind].push(JSON.stringify([field.span]));
    }
  }
  return values;
}

// One exact match per span or grammar occurrence. Extra predictions count in the
// union, and a wrong value on the same span counts once.
export function emptyComparison(): Comparison {
  return { segmentation: { correct: 0, total: 0 }, entry: { correct: 0, total: 0 },
    sense: { correct: 0, total: 0 }, reading: { correct: 0, total: 0 }, grammar: { correct: 0, total: 0 } };
}

export function compareFields(total: Comparison, left: ScoredFields, right: ScoredFields): void {
  const a = matches(left);
  const b = matches(right);
  for (const field of fieldNames) {
    const key = (value: string) => {
      if (field === "entry" || field === "sense" || field === "reading") {
        const [span] = JSON.parse(value) as unknown[];
        return JSON.stringify(span);
      }
      return value;
    };
    const second = new Map(b[field].map((value) => [key(value), value]));
    for (const value of new Set(a[field])) {
      const at = key(value);
      total[field].total++;
      if (second.get(at) === value && ((field !== "sense" && field !== "reading")
        || (JSON.parse(value) as unknown[]).length > 1)) total[field].correct++;
      second.delete(at);
    }
    total[field].total += second.size;
  }
  total.grammar.total += Math.max(
    left.dropped?.filter(({ kind }) => kind === "grammar").length ?? 0,
    right.dropped?.filter(({ kind }) => kind === "grammar").length ?? 0,
  );
}

export function sameFields(a: ScoredFields, b: ScoredFields): boolean {
  if (a.dropped?.length || b.dropped?.length) return false;
  const comparison = emptyComparison();
  compareFields(comparison, a, b);
  return fieldNames.every((field) => exact(comparison, field))
    && a.units.every((unit, i) => {
      const other = b.units[i];
      return !("reason" in unit) || (other && "reason" in other && unit.reason === other.reason);
    });
}

function exact(comparison: Comparison, field: Field): boolean {
  return comparison[field].correct === comparison[field].total;
}

const missing: Fields = { units: [], grammar: [] };
type Annotations = ReadonlyMap<string, ScoredFields>;
type Trials = readonly [Annotations, Annotations];

function agreement(trials: Trials, keys: readonly string[], gold?: Annotations) {
  const compared = emptyComparison();
  const agreedFieldAccuracy = emptyComparison();
  const agreedRecordAccuracy = emptyComparison();
  let present = 0;
  let agreedRecords = 0;
  let agreedRecordsOnGold = 0;
  let correctRecordsOnGold = 0;
  for (const key of keys) {
    const a = trials[0].get(key);
    const b = trials[1].get(key);
    if (!a || !b) continue;
    present++;
    const pair = emptyComparison();
    compareFields(pair, a, b);
    const expected = gold?.get(key);
    const agreed = sameFields(a, b);
    if (agreed) agreedRecords++;
    const correctness = emptyComparison();
    if (expected) {
      compareFields(correctness, a, expected);
      if (agreed) {
        agreedRecordsOnGold++;
        if (sameFields(a, expected)) correctRecordsOnGold++;
        compareFields(agreedRecordAccuracy, a, expected);
      }
    }
    for (const field of fieldNames) {
      compared[field].correct += pair[field].correct;
      compared[field].total += pair[field].total;
      if (expected && exact(pair, field)) {
        agreedFieldAccuracy[field].correct += correctness[field].correct;
        agreedFieldAccuracy[field].total += correctness[field].total;
      }
    }
  }
  return { requested: keys.length, present, agreedRecords, compared, agreedRecordsOnGold, correctRecordsOnGold,
    agreedFieldAccuracy, agreedRecordAccuracy };
}

export function scoreExperiment(input: {
  sampleKeys: string[];
  goldKeys: string[];
  reviewers: [Annotations, Annotations, Annotations];
  baseline: Annotations;
  annotator: Annotations;
  cheap: Trials;
}) {
  const [first, second, third] = input.reviewers;
  const gold = new Map<string, Fields>();
  const disputes: string[] = [];
  for (const key of input.goldKeys) {
    const a = first.get(key);
    const b = second.get(key);
    const c = third.get(key);
    if (a && b && c && sameFields(a, b) && sameFields(a, c)) gold.set(key, a);
    else disputes.push(key);
  }

  const accuracy = { annotator: emptyComparison(), baseline: emptyComparison() };
  const goldCoverage = { annotator: 0, baseline: 0 };
  for (const [key, fields] of gold) {
    for (const source of ["annotator", "baseline"] as const) {
      const record = input[source].get(key);
      if (record) goldCoverage[source]++;
      compareFields(accuracy[source], record ?? missing, fields);
    }
  }
  const comparable = fieldNames.every((field) => accuracy.annotator[field].total > 0 && accuracy.baseline[field].total > 0);
  const hasCoverage = goldCoverage.annotator === gold.size && goldCoverage.baseline === gold.size;
  return {
    gold,
    disputes,
    accuracy,
    goldCoverage,
    pass: comparable && hasCoverage ? fieldNames.every((field) => {
      const a = accuracy.annotator[field];
      const b = accuracy.baseline[field];
      return a.correct * b.total >= b.correct * a.total;
    }) : null,
    strongAgreement: agreement([first, second], input.goldKeys),
    cheapAgreement: agreement(input.cheap, input.sampleKeys, gold),
  };
}
