import { createHash } from "node:crypto";

export type Span = [start: number, end: number];
export const reasons = ["punctuation", "numeral", "name", "no-entry"] as const;
export type Reason = typeof reasons[number];
export type Unit = (
  | { span: Span; entry: string; sense?: number; reading?: string; unsure?: true }
  | { span: Span; reason: Reason; lookup?: string[] }) & { children?: Unit[] };
export type Grammar = { point: string; spans: Span[] };
export type DroppedField =
  | { kind: "reading" | "sense" | "reason" | "lookup" | "unsure"; span: Span }
  | { kind: "grammar" };
export type Fields = { units: Unit[]; grammar: Grammar[] };
export type GrammarBySense = Readonly<Record<string, Readonly<Record<string, string>>>>;
export const fileRoutes = ["subagent", "api", "local"] as const;
export type FileRoute = typeof fileRoutes[number];
const ignoreCase = (value: string) => Array.from(value, (letter) => `[${letter}${letter.toUpperCase()}]`).join("");
const rollingAliases = ["opus", "sonnet", "haiku", "fable", "latest", "default", "auto"].map(ignoreCase).join("|");
const vendorPattern = "^[a-zA-Z0-9][a-zA-Z0-9._-]*/";
const namePattern = "[a-zA-Z0-9][a-zA-Z0-9._:@+-]*$";
export const modelPattern = `${vendorPattern}(?!(?:${rollingAliases}|.*[-:@]${ignoreCase("latest")})$)${namePattern}`;
export const qualifiedModelPattern = new RegExp(vendorPattern + namePattern, "u");
export type Annotation = Fields & {
  text: string;
  by: { model: string; route?: FileRoute | "openrouter"; prompt: string; lexicon: string; grammarRule?: string;
    lookupFrom?: string };
};
export type Reference = {
  entries: ReadonlyMap<string, { senses: number; readings: readonly string[] }>;
  points: ReadonlySet<string>;
  offered?: ReadonlyMap<string, ReadonlySet<string>>;
  lookupFrom?: ReadonlyMap<string, string>;
  wholeEntry?: ReadonlyMap<string, string>;
};

export function hash(text: string | Buffer): string {
  return createHash("sha256").update(text).digest("hex");
}

export function isFullModelId(value: unknown): value is string {
  return typeof value === "string" && new RegExp(modelPattern, "u").test(value);
}

export function compareSpans(a: Span, b: Span): number {
  return a[0] - b[0] || a[1] - b[1];
}

export function* allUnits(units: Unit[]): Generator<Unit> {
  for (const unit of units) {
    yield unit;
    if (unit.children) yield* allUnits(unit.children);
  }
}

export function addGrammarBySense({ units, grammar }: Fields, rules: GrammarBySense, points: ReadonlySet<string>): Grammar[] {
  const result = [...grammar];
  const present = new Set(grammar.map(({ point, spans }) => JSON.stringify([point, spans])));
  for (const unit of allUnits(units)) {
    if (!("entry" in unit) || unit.sense === undefined) continue;
    const point = rules[unit.entry]?.[unit.sense];
    if (!point || !points.has(point)) continue;
    const spans = [unit.span];
    const key = JSON.stringify([point, spans]);
    if (present.has(key)) continue;
    result.push({ point, spans });
    present.add(key);
  }
  return result;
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
    children: array({ $ref: "#/properties/annotations/items/properties/units/items" }),
    entry: { type: ["string", "null"] },
    sense: { type: ["integer", "null"] },
    reading: { type: ["string", "null"] },
    reason: { enum: [...reasons, null], type: ["string", "null"] },
    lookup: array({ type: "string" }),
    unsure: { type: "boolean" },
  })),
  grammar: array(grammarSchema),
});
export const annotationOutputSchema = object({ annotations: array(answerSchema) });
export const responseFormat = {
  type: "json_schema",
  json_schema: { name: "sentence_annotations", strict: true, schema: annotationOutputSchema },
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

function unit(value: unknown, length: number, ref: Reference | undefined, text: string,
  dropped?: DroppedField[]): Unit {
  const row = properties(value);
  const at = span(row.span, length);
  const discard = (kind: Exclude<DroppedField, { kind: "grammar" }>["kind"], error: string) => {
    if (!dropped) throw new Error(error);
    dropped.push({ kind, span: at });
  };
  if (row.unsure !== undefined && typeof row.unsure !== "boolean") discard("unsure", "Expected a boolean unsure mark");
  let lookup: string[] = [];
  if (row.lookup !== undefined) {
    if (!Array.isArray(row.lookup) || row.lookup.length > 3 || row.lookup.some((word) =>
      typeof word !== "string" || !word.trim() || [...word.trim()].length > 64)) {
      discard("lookup", "Expected up to three dictionary forms of 1 to 64 characters");
    } else {
      lookup = [...new Set(row.lookup.map((word: string) => word.trim()))];
    }
  }
  if (row.entry == null) {
    const reason = reasons.includes(row.reason as Reason) ? row.reason as Reason : undefined;
    if (!reason) discard("reason", "An unlinked unit needs a reason");
    if (row.sense != null) discard("sense", "An unlinked unit cannot have a sense");
    if (row.reading != null) discard("reading", "An unlinked unit cannot have a reading");
    if (row.unsure === true) discard("unsure", "Only linked units can be unsure");
    const canRequest = reason === "no-entry" && !ref?.lookupFrom?.has(text);
    if (lookup.length && !canRequest) discard("lookup", "Only first-pass no-entry units can request lookups");
    return { span: at, reason: reason ?? "no-entry", ...(lookup.length && canRequest ? { lookup } : {}) };
  }
  if (typeof row.entry !== "string" || !row.entry) throw new Error("Invalid entry");
  const entry = ref?.entries.get(row.entry);
  if (ref && !entry) throw new Error("Entry does not exist");
  const offered = ref?.offered?.get(text);
  if (row.entry === ref?.wholeEntry?.get(text)) {
    if (at[0] !== 0 || at[1] !== length || !Array.isArray(row.children) || row.children.length < 2) {
      throw new Error("The context entry can only label the whole text with parts");
    }
  } else if (offered && !offered.has(row.entry)) {
    throw new Error("Entry was not offered for this text");
  }
  const result: Unit = { span: at, entry: row.entry };
  if (row.unsure === true) result.unsure = true;
  if (lookup.length) discard("lookup", "A linked unit cannot request lookups");
  if (row.reason != null) discard("reason", "A linked unit cannot have a reason");
  if (row.sense != null) {
    if (typeof row.sense !== "number" || !Number.isSafeInteger(row.sense) || row.sense < 1 || (entry && row.sense > entry.senses)) {
      discard("sense", "Sense does not exist on the entry");
    } else {
      result.sense = row.sense;
    }
  } else if (entry?.senses) {
    discard("sense", "A linked unit needs a sense when the entry has senses");
  }
  if (row.reading != null) {
    if (typeof row.reading !== "string" || !row.reading || (entry && !entry.readings.includes(row.reading))) {
      discard("reading", "Reading does not exist on the entry");
    } else {
      result.reading = row.reading;
    }
  }
  return result;
}

export function validate(value: unknown, text: string, ref?: Reference, dropped?: DroppedField[]): Fields {
  const row = properties(value);
  if (!Array.isArray(row.units)) throw new Error("Expected units");
  const length = [...text].length;
  if (!length) throw new Error("Empty sentence");
  function tree(values: unknown[], [start, end]: Span): Unit[] {
    let cursor = start;
    const units = values.map((value) => {
      const result = unit(value, length, ref, text, dropped);
      if (result.span[0] !== cursor || result.span[1] > end) throw new Error("Units must tile the text in order");
      cursor = result.span[1];
      const { children = [] } = properties(value);
      if (!Array.isArray(children) || children.length === 1) throw new Error("Expected zero or at least two children");
      if (children.length) result.children = tree(children, result.span);
      return result;
    });
    if (cursor !== end) throw new Error("Units must cover the entire text of their parent");
    return units;
  }
  const units = tree(row.units, [0, length]);

  const grammar = new Map<string, Grammar>();
  if (!Array.isArray(row.grammar)) {
    if (!dropped) throw new Error("Expected grammar");
    dropped.push({ kind: "grammar" });
  } else {
    for (const value of row.grammar) {
      try {
        const { point, spans } = properties(value);
        if (typeof point !== "string" || !point || (ref && !ref.points.has(point)) || !Array.isArray(spans) || !spans.length) {
          throw new Error("Invalid grammar point or missing spans");
        }
        const sorted = spans.map((value) => span(value, length)).sort(compareSpans);
        if (sorted.some((at, index) => index > 0 && sorted[index - 1]![1] > at[0])) {
          throw new Error("Spans within a grammar occurrence must be disjoint");
        }
        const key = JSON.stringify([point, sorted]);
        if (grammar.has(key)) throw new Error("Duplicate grammar occurrence");
        grammar.set(key, { point, spans: sorted });
      } catch (error) {
        if (!dropped) throw error;
        dropped.push({ kind: "grammar" });
      }
    }
  }
  const sorted = [...grammar].sort(([a, first], [b, second]) =>
    first.point < second.point ? -1 : first.point > second.point ? 1 : compareSpans(first.spans[0]!, second.spans[0]!)
      || (a < b ? -1 : a > b ? 1 : 0)).map(([, occurrence]) => occurrence);
  return { units, grammar: sorted };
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

type AnnotationContext = {
  promptVersion: string;
  lexiconVersion: string;
  reference: Reference;
  grammarBySense?: GrammarBySense;
};

export function grammarRule(context: AnnotationContext): string | undefined {
  return context.grammarBySense ? `sense@${hash(JSON.stringify(context.grammarBySense))}` : undefined;
}

export function checkBatch(
  value: unknown, texts: readonly string[], context: AnnotationContext,
  model: string | undefined, route: NonNullable<Annotation["by"]["route"]>,
) {
  let answers = new Map<number, unknown>();
  try {
    answers = batchAnswers(value, texts.length);
  } catch {
    // A malformed answer leaves all sentences eligible for another attempt.
  }
  const records: { key: string; annotation: Annotation; dropped?: DroppedField[] }[] = [];
  const rejected: { key: string; error: string }[] = [];
  const rule = grammarRule(context);
  for (const [index, text] of texts.entries()) {
    const key = hash(text);
    try {
      if (!model) throw new Error("Answer did not identify a full model ID");
      const answer = answers.get(index + 1);
      if (!answer) throw new Error("Missing or duplicate answer");
      const dropped: DroppedField[] = [];
      const fields = validate(answer, text, context.reference, dropped);
      if (context.grammarBySense) {
        fields.grammar = addGrammarBySense(fields, context.grammarBySense, context.reference.points);
      }
      const lookupFrom = context.reference.lookupFrom?.get(text);
      records.push({ key, annotation: { text, ...fields, by: {
        model, route, prompt: context.promptVersion, lexicon: context.lexiconVersion,
        ...(rule ? { grammarRule: rule } : {}),
        ...(lookupFrom ? { lookupFrom } : {}),
      } }, ...(dropped.length ? { dropped } : {}) });
    } catch (error) {
      rejected.push({ key, error: error instanceof Error ? error.message : "Invalid annotation" });
    }
  }
  return { records, rejected };
}
