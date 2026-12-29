import { allUnits, type Span, compareSpans, hash, type DroppedField, type Fields } from "./record.ts";

export const fieldNames = ["segmentation", "entry", "sense", "reading", "grammar"] as const;
export type Field = typeof fieldNames[number];

export function sentenceSplit(key: string) {
  return key[0]! < "8" ? "development" : "held-out";
}

// Split the sorted sentence keys in half, rounding the development count up.
export function splitSentenceKeysByRank(keys: readonly string[]) {
  const sorted = [...keys].sort();
  const middle = Math.ceil(sorted.length / 2);
  return { development: sorted.slice(0, middle), "held-out": sorted.slice(middle) };
}

type Count = { correct: number; total: number };
type FieldValue = string | null | undefined;
type Positions = Record<Field, Map<string, FieldValue>>;
export type ScoredFields = Fields & { dropped?: readonly DroppedField[] };
type Annotations = ReadonlyMap<string, ScoredFields>;
type Trials = readonly [Annotations, Annotations];

function byField<T>(make: () => T): Record<Field, T> {
  return { segmentation: make(), entry: make(), sense: make(), reading: make(), grammar: make() };
}

function count(): Count {
  return { correct: 0, total: 0 };
}

function positions(annotation?: ScoredFields): Positions {
  const fields: Positions = byField(() => new Map());
  if (!annotation) return fields;
  for (const unit of allUnits(annotation.units)) {
    const span = JSON.stringify(unit.span);
    fields.segmentation.set(span, span);
    if ("entry" in unit) {
      fields.entry.set(span, unit.entry);
      fields.sense.set(span, JSON.stringify([unit.entry, unit.sense ?? null]));
      if (unit.reading) fields.reading.set(span, JSON.stringify([unit.entry, unit.reading]));
    }
  }
  for (const { point, spans } of annotation.grammar) {
    const occurrence = JSON.stringify([point, [...spans].sort(compareSpans)]);
    fields.grammar.set(occurrence, occurrence);
  }
  let invalidGrammar = 0;
  for (const field of annotation.dropped ?? []) {
    if (field.kind === "sense" || field.kind === "reading") {
      fields[field.kind].set(JSON.stringify(field.span), null);
    } else if (field.kind === "grammar") {
      fields.grammar.set(`invalid:${invalidGrammar++}`, null);
    }
  }
  return fields;
}

function sameRecord(a: ScoredFields, b: ScoredFields): boolean {
  if (a.dropped?.length || b.dropped?.length) return false;
  const first = positions(a);
  const second = positions(b);
  const others = [...allUnits(b.units)];
  return fieldNames.every((field) => first[field].size === second[field].size
    && [...first[field]].every(([at, value]) => second[field].get(at) === value))
    && [...allUnits(a.units)].every((unit, i) => {
      const other = others[i];
      return !("reason" in unit) || (other && "reason" in other && unit.reason === other.reason);
    });
}

type GoldRecord = { partial?: boolean; fields: Positions; grammarAbsenceKnown: boolean };
type Gold = Map<string, GoldRecord>;

export type GoldRow = {
  partial?: boolean;
  key: string;
  text: string;
  split: "development" | "held-out";
  grammarAbsenceKnown: boolean;
  fields: Record<Field, [string, string | null][]>;
};

export function readGold(rows: Iterable<unknown>) {
  const gold: Gold = new Map();
  const heldOut: string[] = [];
  let number = 0;
  for (const row of rows) {
    number++;
    if (!row || typeof row !== "object") throw new Error(`Expected a gold record object at row ${number}`);
    const { key, text, split, grammarAbsenceKnown, fields, partial } = row as GoldRow;
    if (typeof text !== "string" || hash(text) !== key || gold.has(key)
        || (split !== "development" && split !== "held-out") || typeof grammarAbsenceKnown !== "boolean"
        || !fields || typeof fields !== "object") {
      throw new Error(`Invalid or duplicate gold record at row ${number}`);
    }
    const positions = byField(() => new Map<string, FieldValue>());
    for (const field of fieldNames) {
      if (!Array.isArray(fields[field])) throw new Error(`Missing gold field in ${key} (${field})`);
      for (const position of fields[field]) {
        if (!Array.isArray(position) || position.length !== 2) {
          throw new Error(`Invalid gold position in ${key} (${field})`);
        }
        const [at, value] = position;
        if (typeof at !== "string" || (value !== null && typeof value !== "string") || positions[field].has(at)) {
          throw new Error(`Invalid or duplicate gold position in ${key} (${field})`);
        }
        positions[field].set(at, value);
      }
    }
    gold.set(key, { fields: positions, grammarAbsenceKnown, partial: partial === true });
    if (split === "held-out") heldOut.push(key);
  }
  if (!gold.size) throw new Error("Expected at least one gold record");
  return { gold, all: [...gold.keys()], heldOut };
}

function incompleteGrammar(answer: Positions): boolean {
  return answer.grammar.has("invalid:0");
}

function majority(reviewers: Positions[]) {
  const fields: Positions = byField(() => new Map());
  for (const field of fieldNames) {
    const places = new Set(reviewers.flatMap((answer) => [...answer[field].keys()]));
    for (const at of places) {
      if (field === "grammar" && at.startsWith("invalid:")) continue;
      const votes = new Map<FieldValue, number>();
      for (const answer of reviewers) {
        const value = answer[field].get(at);
        if (value === null || (value === undefined && field === "grammar" && incompleteGrammar(answer))) continue;
        votes.set(value, (votes.get(value) ?? 0) + 1);
      }
      const winner = [...votes].find(([, votes]) => votes >= 2);
      // Undefined is an agreed absence. Null is an undecided position.
      fields[field].set(at, winner ? winner[0] : null);
    }
  }
  return { fields, grammarAbsenceKnown: reviewers.filter((answer) => !incompleteGrammar(answer)).length >= 2 };
}

export function buildGold(keys: readonly string[], reviewers: readonly Annotations[]): Gold {
  const gold: Gold = new Map();
  for (const key of keys) {
    const answers = reviewers.flatMap((reviewer) => {
      const answer = reviewer.get(key);
      return answer ? [positions(answer)] : [];
    });
    if (answers.length >= 2) gold.set(key, majority(answers));
  }
  return gold;
}

function goldValue(expected: GoldRecord, field: Field, at: string) {
  const positions = expected.fields[field];
  if (field === "grammar" && !at.startsWith("invalid:") && !expected.grammarAbsenceKnown && !positions.has(at)) return null;
  return positions.get(at);
}

export function goldSummary(gold: Gold, keys: readonly string[]) {
  const counts = byField(() => ({ items: 0, undecided: 0 }));
  for (const key of keys) {
    const expected = gold.get(key);
    if (!expected) continue;
    for (const field of fieldNames) {
      for (const value of expected.fields[field].values()) {
        if (value === null) counts[field].undecided++;
        else if (value !== undefined) counts[field].items++;
      }
    }
  }
  return counts;
}

export function scoreUnsure(gold: Gold, answers: Annotations) {
  const marked = { wrong: 0, judged: 0, unjudged: 0 };
  const unmarked = { wrong: 0, judged: 0, unjudged: 0 };
  let sentences = 0;
  for (const [key, expected] of gold) {
    const answer = answers.get(key);
    if (!answer) continue;
    sentences++;
    for (const unit of allUnits(answer.units)) {
      if (!("entry" in unit)) continue;
      const result = unit.unsure ? marked : unmarked;
      const at = JSON.stringify(unit.span);
      const entry = expected.fields.entry.get(at);
      const sense = expected.fields.sense.get(at);
      // A marked span without an entry row is reviewed as unlinked, including in partial gold.
      const knownUnlinked = expected.fields.segmentation.get(at) != null && !expected.fields.entry.has(at);
      if (entry == null && sense == null && !knownUnlinked) {
        result.unjudged++;
        continue;
      }
      result.judged++;
      const [senseEntry, senseNumber] = sense == null ? [] : JSON.parse(sense) as [string, number | null];
      if (knownUnlinked || (entry != null && entry !== unit.entry)
          || (sense != null && (senseEntry !== unit.entry || senseNumber !== (unit.sense ?? null)))) result.wrong++;
    }
  }
  const rate = (group: typeof marked) => ({ ...group, wrongRate: group.judged ? group.wrong / group.judged : null });
  return { goldSentences: gold.size, sentences, marked: rate(marked), unmarked: rate(unmarked) };
}

// A known expression may stand alone, or its known parts may cover it.
function alternatives(expected: GoldRecord, actual: Positions) {
  const known = [...expected.fields.segmentation].filter(([, value]) => value != null)
    .map(([at]) => ({ at, span: JSON.parse(at) as Span }));
  const matched = known.filter(({ at }) => actual.segmentation.has(at)).sort((a, b) => a.span[0] - b.span[0] || b.span[1] - a.span[1]);
  const optional = new Set<string>();
  for (const { at, span: [start, end] } of known) {
    if (actual.segmentation.has(at)) continue;
    let cursor = start;
    for (const { span: [a, b] } of matched) {
      if (a <= start && end <= b) cursor = end;
      if (a === cursor && b <= end) cursor = b;
    }
    if (cursor === end) optional.add(at);
  }
  return (field: Field, at: string) => {
    if (field === "grammar") return false;
    if (optional.has(at)) return true;
    if (!expected.partial) return false;
    if (field === "sense" || field === "reading") return !expected.fields[field].has(at);
    const [start, end] = JSON.parse(at) as Span;
    return !known.some(({ span: [a, b] }) => start < b && a < end);
  };
}

export function scoreAgainstGold(gold: Gold, keys: readonly string[], annotations: Annotations) {
  const accuracy = byField(count);
  const readingWhenEntryMatches = { ...count(), missing: 0 };
  let coverage = 0;
  let grammarGold = 0;
  let grammarPredicted = 0;
  for (const key of keys) {
    const expected = gold.get(key);
    if (!expected) continue;
    const record = annotations.get(key);
    if (record) coverage++;
    const actual = positions(record);
    const skip = alternatives(expected, actual);
    for (const field of fieldNames) {
      for (const at of new Set([...expected.fields[field].keys(), ...actual[field].keys()])) {
        if (skip(field, at)) continue;
        const want = goldValue(expected, field, at);
        const got = actual[field].get(at);
        if (want === null || (want === undefined && got === undefined)) continue;
        accuracy[field].total++;
        if (want !== undefined && want === got) accuracy[field].correct++;
        if (field === "grammar") {
          if (want !== undefined) grammarGold++;
          if (got !== undefined) grammarPredicted++;
        }
        if (field === "reading" && want !== undefined
            && actual.entry.get(at) === (JSON.parse(want) as [string, string])[0]) {
          readingWhenEntryMatches.total++;
          if (want === got) readingWhenEntryMatches.correct++;
          if (got === undefined) readingWhenEntryMatches.missing++;
        }
      }
    }
  }
  return { accuracy, coverage, readingWhenEntryMatches, grammar: {
    precision: { correct: accuracy.grammar.correct, total: grammarPredicted },
    recall: { correct: accuracy.grammar.correct, total: grammarGold },
  } };
}

function agreement(trials: Trials, keys: readonly string[], gold?: Gold) {
  const compared = byField(count);
  const agreedFieldAccuracy = byField(count);
  const agreedRecordAccuracy = byField(count);
  let present = 0;
  let agreedRecords = 0;
  let agreedRecordsOnGold = 0;
  let correctRecordsOnGold = 0;
  for (const key of keys) {
    const first = trials[0].get(key);
    const second = trials[1].get(key);
    if (!first || !second) continue;
    present++;
    const a = positions(first);
    const b = positions(second);
    const expected = gold?.get(key);
    const skipFirst = expected && alternatives(expected, a);
    const skipSecond = expected && alternatives(expected, b);
    const agreed = sameRecord(first, second);
    if (agreed) agreedRecords++;
    if (agreed && expected) agreedRecordsOnGold++;
    let recordCorrect = true;
    for (const field of fieldNames) {
      for (const at of new Set([...a[field].keys(), ...b[field].keys(), ...(expected?.fields[field].keys() ?? [])])) {
        const left = a[field].get(at);
        const right = b[field].get(at);
        const same = left !== null && left === right;
        if (left !== undefined || right !== undefined) {
          compared[field].total++;
          if (same) compared[field].correct++;
        }
        if (!expected || (skipFirst?.(field, at) && skipSecond?.(field, at))) continue;
        const want = goldValue(expected, field, at);
        if (want === null || (left === undefined && want === undefined)) continue;
        if (same && left !== undefined) {
          agreedFieldAccuracy[field].total++;
          if (left === want) agreedFieldAccuracy[field].correct++;
        }
        if (agreed) {
          agreedRecordAccuracy[field].total++;
          if (left === want) agreedRecordAccuracy[field].correct++;
          else recordCorrect = false;
        }
      }
    }
    if (agreed && expected && recordCorrect) correctRecordsOnGold++;
  }
  return { requested: keys.length, present, agreedRecords, compared, agreedRecordsOnGold, correctRecordsOnGold,
    agreedFieldAccuracy, agreedRecordAccuracy };
}

export function passesBaseline(
  candidate: ReturnType<typeof scoreAgainstGold>, baseline: ReturnType<typeof scoreAgainstGold>,
  goldFields: ReturnType<typeof goldSummary>, keyCount: number,
) {
  if (candidate.coverage !== keyCount || baseline.coverage !== keyCount
    || fieldNames.some((field) => goldFields[field].items < 100)) return null;
  return fieldNames.every((field) => {
    const a = candidate.accuracy[field];
    const b = baseline.accuracy[field];
    return a.correct * b.total >= b.correct * a.total;
  });
}

export function scoreExperiment(input: {
  sampleKeys: string[];
  goldKeys: string[];
  reviewers: readonly [Annotations, Annotations, Annotations];
  baseline: Annotations;
  annotator: Annotations;
  cheap: Trials;
  unanimousReviewers?: readonly [Annotations, Annotations, Annotations];
}) {
  const gold = buildGold(input.goldKeys, input.reviewers);
  const unanimous: string[] = [];
  const disputes: string[] = [];
  for (const key of input.goldKeys) {
    const [a, b, c] = (input.unanimousReviewers ?? input.reviewers).map((reviewer) => reviewer.get(key));
    if (a && b && c && sameRecord(a, b) && sameRecord(a, c)) unanimous.push(key);
    else disputes.push(key);
  }
  const goldFields = goldSummary(gold, input.goldKeys);
  const annotator = scoreAgainstGold(gold, input.goldKeys, input.annotator);
  const baseline = scoreAgainstGold(gold, input.goldKeys, input.baseline);
  const accuracy = { annotator: annotator.accuracy, baseline: baseline.accuracy };
  const goldCoverage = { annotator: annotator.coverage, baseline: baseline.coverage };
  return {
    gold, unanimous, disputes, goldFields, accuracy, goldCoverage,
    readingWhenEntryMatches: { annotator: annotator.readingWhenEntryMatches, baseline: baseline.readingWhenEntryMatches },
    grammar: { annotator: annotator.grammar, baseline: baseline.grammar },
    pass: passesBaseline(annotator, baseline, goldFields, gold.size),
    strongAgreement: agreement([input.reviewers[0], input.reviewers[1]], input.goldKeys),
    cheapAgreement: agreement(input.cheap, input.sampleKeys, gold),
  };
}
