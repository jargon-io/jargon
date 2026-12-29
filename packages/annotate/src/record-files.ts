import { readFileSync } from "node:fs";
import { hash, validate, type Annotation } from "./record.ts";
import { type ScoredFields } from "./score.ts";

function* jsonLines(bytes: Buffer, source: string): Generator<unknown> {
  for (const [index, line] of bytes.toString("utf8").split("\n").entries()) {
    if (!line.trim()) continue;
    try {
      yield JSON.parse(line) as unknown;
    } catch (error) {
      throw new Error(`${source} line ${index + 1}: invalid JSON`, { cause: error });
    }
  }
}

export function rows(file: string) {
  return jsonLines(readFileSync(file), file);
}

type StoredAnnotation = Omit<Annotation, "by"> & { by?: Annotation["by"] };
type AnnotationRecord = { key: string; annotation: StoredAnnotation; dropped?: ScoredFields["dropped"] };
type FlatBaseline = StoredAnnotation & Pick<AnnotationRecord, "key" | "dropped">;
type Selection = { baseline?: boolean; keys?: ReadonlySet<string> };

export function readRecords(bytes: Buffer, { baseline, keys }: Selection = {}, source = "Record") {
  const records = new Map<string, AnnotationRecord>();
  const seen = new Set<string>();
  for (const row of jsonLines(bytes, source)) {
    const record = row as AnnotationRecord | FlatBaseline | null;
    if (!record || typeof record.key !== "string") throw new Error(`${source}: expected a keyed annotation record`);
    const { key, dropped } = record;
    if (seen.has(key)) throw new Error(`${source}: duplicate annotation ${key}`);
    seen.add(key);
    if (keys && !keys.has(key)) continue;
    const annotation = baseline ? record as FlatBaseline : (record as AnnotationRecord).annotation;
    if (typeof annotation?.text !== "string" || key !== hash(annotation.text)) {
      throw new Error(`${source}: annotation key does not match its text (${key})`);
    }
    try {
      records.set(key, { ...record, annotation: { ...annotation, ...validate(annotation, annotation.text) }, dropped });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${source}: invalid annotation ${key}: ${message}`, { cause: error });
    }
  }
  return records;
}

export type Answer = ScoredFields & { text: string };

export function readAnnotations(file: string, { normalize, ...selection }: Selection & {
  normalize?: (text: string, fields: ScoredFields) => ScoredFields;
} = {}) {
  const records = readRecords(readFileSync(file), selection, file);
  return new Map([...records].map(([key, { annotation: { text, units, grammar }, dropped }]) => {
    const fields = { units, grammar, dropped };
    return [key, { ...(normalize ? normalize(text, fields) : fields), text } satisfies Answer];
  }));
}
