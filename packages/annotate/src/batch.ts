import { isDeepStrictEqual } from "node:util";
import { annotationOutputSchema, checkBatch, fileRoutes, grammarRule, hash, isFullModelId, modelPattern, type FileRoute,
  type GrammarBySense, type Reference } from "./record.ts";

const version = 1;
const task = "sentence-annotation";
const batchIdPattern = "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$";
const digestPattern = "^[0-9a-f]{64}$";
const digest = { type: "string", pattern: digestPattern };
export const batchSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  required: ["version", "task", "batchId", "input", "sentences", "system", "user", "answerSchema"],
  additionalProperties: false,
  properties: {
    version: { const: version },
    task: { const: task },
    batchId: { type: "string", pattern: batchIdPattern },
    input: digest,
    sentences: { type: "array", minItems: 1, uniqueItems: true, items: digest },
    system: { type: "string" },
    user: { type: "string" },
    answerSchema: { type: "object" },
  },
};

export const answerSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  required: ["version", "task", "batchId", "model", "route", "annotations"],
  additionalProperties: false,
  properties: {
    version: { const: version },
    task: { const: task },
    batchId: batchSchema.properties.batchId,
    model: { type: "string", pattern: modelPattern },
    route: { enum: fileRoutes },
    annotations: annotationOutputSchema.properties.annotations!,
  },
};

export type BatchSource = {
  inputVersion: string;
  promptVersion: string;
  lexiconVersion: string;
  system: string;
  reference: Reference;
  grammarBySense?: GrammarBySense;
  texts: ReadonlyMap<string, string>;
  prompt: (keys: readonly string[]) => string;
};

/** The file envelope shared by model tasks. Each task supplies its own prompt and answer fields. */
export function batchFile<Schema extends object>(task: string, batchId: string, input: string, sentences: readonly string[],
  system: string, user: string, answerSchema: Schema) {
  return { version, task, batchId, input, sentences, system, user, answerSchema };
}

export function batchAnswerSchema(task: string, field: string, output: object) {
  return {
    ...answerSchema,
    required: ["version", "task", "batchId", "model", "route", field],
    properties: { version: answerSchema.properties.version, task: { const: task },
      batchId: answerSchema.properties.batchId, model: answerSchema.properties.model,
      route: answerSchema.properties.route, [field]: output },
  };
}

export function annotationRequest<Items>(source: { system: string; prompt: (items: Items) => string }, items: Items) {
  return { system: source.system, user: source.prompt(items), outputSchema: annotationOutputSchema, answerSchema };
}

export function batchFingerprint(source: BatchSource): string {
  return hash(JSON.stringify([version, task, source.inputVersion, source.system, source.promptVersion,
    source.lexiconVersion, grammarRule(source), answerSchema, [...source.texts.keys()]]));
}

export function makeBatch(source: BatchSource, batchId: string, sentences: readonly string[]) {
  const { system, user, answerSchema } = annotationRequest(source, sentences);
  return batchFile(task, batchId, source.inputVersion, sentences, system, user, answerSchema);
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Expected a JSON object");
  return value as Record<string, unknown>;
}

export function readBatchAnswer(task: string, batchId: string, field: string, value: unknown) {
  const answer = object(value);
  if (answer.version !== version || answer.task !== task || answer.batchId !== batchId) {
    throw new Error("Answer version, task or batch ID does not match the batch");
  }
  const { model, route } = answer;
  if (!isFullModelId(model)) {
    throw new Error("Answer needs a full model ID in namespace/model form");
  }
  if (!fileRoutes.includes(route as FileRoute)) throw new Error("Invalid answer route");
  const rows = answer[field];
  if (!Array.isArray(rows)) throw new Error(`Expected a ${field} array`);
  if (Object.keys(answer).some((key) => !["version", "task", "batchId", "model", "route", field].includes(key))) {
    throw new Error("Unexpected answer metadata");
  }
  return { answer, model, route: route as FileRoute, rows: rows as unknown[] };
}

export function checkFileAnswer(source: BatchSource, batchId: string, sentences: readonly string[], value: unknown) {
  const { answer, model, route } = readBatchAnswer(task, batchId, "annotations", value);
  return checkBatch(answer, sentences.map((key) => source.texts.get(key)!), source, model, route);
}

export function validateBatchAnswer(source: BatchSource, batch: unknown, answer: unknown) {
  const file = object(batch);
  const { batchId, sentences } = file;
  if (file.version !== version || file.task !== task || file.input !== source.inputVersion
      || typeof batchId !== "string" || !new RegExp(batchIdPattern, "u").test(batchId)
      || !Array.isArray(sentences) || !sentences.length || sentences.length !== new Set(sentences).size
      || sentences.some((key: string) => !source.texts.has(key))) {
    throw new Error("Batch metadata does not match the pinned input");
  }
  const expected = makeBatch(source, batchId, sentences);
  if (file.system !== expected.system || file.user !== expected.user) {
    throw new Error("Batch prompt does not match the pinned input");
  }
  if (!isDeepStrictEqual(file.answerSchema, expected.answerSchema)
      || Object.keys(file).some((key) => !Object.hasOwn(batchSchema.properties, key))) {
    throw new Error("Batch does not match the file schema");
  }
  return checkFileAnswer(source, batchId, sentences, answer);
}
