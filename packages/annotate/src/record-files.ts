import { readFileSync } from "node:fs";
import { hash, validate, type Annotation } from "./record.ts";
import { type ScoredFields } from "./score.ts";

export function* rows<T>(file: string): Generator<T> {
  for (const [index, line] of readFileSync(file, "utf8").split("\n").entries()) {
    if (!line.trim()) continue;
    try {
      yield JSON.parse(line) as T;
    } catch {
      throw new Error(`Invalid JSON in ${file} on line ${index + 1}`);
    }
  }
}

export type Answer = ScoredFields & { text: string };
type Candidate = { key: string; annotation: Annotation; dropped?: ScoredFields["dropped"] };
type Baseline = Answer & { key: string };

export function readAnnotations(file: string, { baseline, keys, normalize }: {
  baseline?: boolean;
  keys?: ReadonlySet<string>;
  normalize?: (text: string, fields: ScoredFields) => ScoredFields;
} = {}) {
  const answers = new Map<string, Answer>();
  const seen = new Set<string>();
  for (const row of rows<Candidate | Baseline>(file)) {
    if (!row || typeof row.key !== "string") throw new Error(`${file}: expected a keyed annotation record`);
    const { key } = row;
    if (seen.has(key)) throw new Error(`${file}: duplicate annotation ${key}`);
    seen.add(key);
    if (keys && !keys.has(key)) continue;
    const fields = baseline ? row as Baseline : (row as Candidate).annotation;
    if (!fields || typeof fields.text !== "string" || hash(fields.text) !== key) {
      throw new Error(`${file}: annotation key does not match its text (${key})`);
    }
    const { text } = fields;
    try {
      const checked = { ...validate(fields, text), dropped: row.dropped };
      answers.set(key, { ...(normalize ? normalize(text, checked) : checked), text });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${file}: invalid annotation ${key}: ${message}`, { cause: error });
    }
  }
  return answers;
}
