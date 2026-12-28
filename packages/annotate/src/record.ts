import { createHash } from "node:crypto";

export type Span = [start: number, end: number];
export const reasons = ["punctuation", "numeral", "name", "no-entry"] as const;
export type Reason = typeof reasons[number];
export type Unit =
  | { span: Span; entry: string; sense?: number; reading?: string }
  | { span: Span; reason: Reason };
export type Grammar = { point: string; spans: Span[] };
export type Fields = { units: Unit[]; grammar: Grammar[] };
export type Annotation = Fields & {
  text: string;
  by: { model: string; prompt: string; lexicon: string };
};
export type Reference = {
  entries: ReadonlyMap<string, { senses: number; readings: readonly string[] }>;
  points: ReadonlySet<string>;
};

export function hash(text: string | Buffer): string {
  return createHash("sha256").update(text).digest("hex");
}

export function compareSpans(a: Span, b: Span): number {
  return a[0] - b[0] || a[1] - b[1];
}

const array = (items: object) => ({ type: "array", items });
const object = (properties: Record<string, object>) => ({
  type: "object", properties, required: Object.keys(properties), additionalProperties: false,
});
const spanSchema = array({ type: "integer" });
const grammarSchema = object({ point: { type: "string" }, spans: array(spanSchema) });
const answerSchema = object({
  number: { type: "integer" },
  units: array(object({
    span: spanSchema,
    entry: { type: ["string", "null"] },
    sense: { type: ["integer", "null"] },
    reading: { type: ["string", "null"] },
    reason: { enum: [...reasons, null], type: ["string", "null"] },
  })),
  grammar: array(grammarSchema),
});
export const responseFormat = {
  type: "json_schema",
  json_schema: { name: "sentence_annotations", strict: true, schema: object({ annotations: array(answerSchema) }) },
};

function properties(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an object");
  return value as Record<string, unknown>;
}

function span(value: unknown, length: number): Span {
  if (!Array.isArray(value) || value.length !== 2 || !value.every(Number.isSafeInteger)
      || value[0] < 0 || value[1] <= value[0] || value[1] > length) {
    throw new Error("Invalid character span");
  }
  return [value[0], value[1]];
}

function unit(value: unknown, length: number, ref?: Reference): Unit {
  const row = properties(value);
  const at = span(row.span, length);
  if (row.entry == null) {
    if (!reasons.includes(row.reason as Reason) || row.sense != null || row.reading != null) {
      throw new Error("An unlinked unit needs exactly a reason");
    }
    return { span: at, reason: row.reason as Reason };
  }
  if (typeof row.entry !== "string" || !row.entry || row.reason != null) throw new Error("Invalid entry or reason on a linked unit");
  const entry = ref?.entries.get(row.entry);
  if (ref && !entry) throw new Error("Entry does not exist");
  const result: Unit = { span: at, entry: row.entry };
  if (row.sense != null) {
    if (typeof row.sense !== "number" || !Number.isSafeInteger(row.sense) || row.sense < 1 || (entry && row.sense > entry.senses)) {
      throw new Error("Sense does not exist on the entry");
    }
    result.sense = row.sense;
  } else if (entry?.senses) {
    throw new Error("A linked unit needs a sense when the entry has senses");
  }
  if (row.reading != null) {
    if (typeof row.reading !== "string" || !row.reading || (entry && !entry.readings.includes(row.reading))) {
      throw new Error("Reading does not exist on the entry");
    }
    result.reading = row.reading;
  }
  return result;
}

export function validate(value: unknown, text: string, ref?: Reference): Fields {
  const row = properties(value);
  if (!Array.isArray(row.units) || !Array.isArray(row.grammar)) throw new Error("Expected units and grammar");
  const length = [...text].length;
  if (!length) throw new Error("Empty sentence");
  const units = row.units.map((value) => unit(value, length, ref));
  let end = 0;
  for (const unit of units) {
    if (unit.span[0] !== end) throw new Error("Units must tile the text in order");
    end = unit.span[1];
  }
  if (end !== length) throw new Error("Units must cover the entire text");

  const grammar: Grammar[] = row.grammar.map((value) => {
    const { point, spans } = properties(value);
    if (typeof point !== "string" || !point || (ref && !ref.points.has(point)) || !Array.isArray(spans) || !spans.length) {
      throw new Error("Invalid grammar point or missing spans");
    }
    const sorted = spans.map((value) => span(value, length)).sort(compareSpans);
    if (sorted.some((at, index) => index > 0 && sorted[index - 1]![1] > at[0])) {
      throw new Error("Spans within a grammar occurrence must be disjoint");
    }
    return { point, spans: sorted };
  });
  grammar.sort((a, b) => a.point < b.point ? -1 : a.point > b.point ? 1 : compareSpans(a.spans[0]!, b.spans[0]!)
    || (JSON.stringify(a.spans) < JSON.stringify(b.spans) ? -1 : JSON.stringify(a.spans) === JSON.stringify(b.spans) ? 0 : 1));
  if (grammar.some((item, index) => index > 0 && JSON.stringify(grammar[index - 1]) === JSON.stringify(item))) {
    throw new Error("Duplicate grammar occurrence");
  }
  return { units, grammar };
}

export function batchAnswers(value: unknown, size: number): Map<number, unknown> {
  const { annotations } = properties(value);
  if (!Array.isArray(annotations)) throw new Error("Expected annotations");
  const answers = new Map<number, unknown>();
  const duplicates = new Set<number>();
  for (const annotation of annotations) {
    if (!annotation || typeof annotation !== "object") continue;
    const number = (annotation as Record<string, unknown>).number;
    if (typeof number !== "number" || !Number.isSafeInteger(number) || number < 1 || number > size) continue;
    if (answers.has(number)) duplicates.add(number);
    answers.set(number, annotation);
  }
  for (const number of duplicates) answers.delete(number);
  return answers;
}
