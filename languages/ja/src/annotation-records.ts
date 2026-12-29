import { readFileSync } from "node:fs";
import { allUnits, hash, validate, type Annotation, type DroppedField } from "@jargon/annotate";
import { lexiconVersion, lookupDigest, promptVersion, type Input, type LookupRequests } from "./annotation.ts";

export type AnnotationRecord = { key: string; annotation: Annotation; dropped?: DroppedField[] };

export function readRecords(bytes: Buffer) {
  const records = new Map<string, AnnotationRecord>();
  for (const [index, line] of bytes.toString("utf8").split("\n").entries()) {
    if (!line.trim()) continue;
    try {
      const record = JSON.parse(line) as AnnotationRecord;
      const { key, annotation } = record;
      if (typeof annotation?.text !== "string" || key !== hash(annotation.text) || records.has(key)) {
        throw new Error("Invalid or duplicate annotation key");
      }
      records.set(key, { ...record, annotation: { ...annotation, ...validate(annotation, annotation.text) } });
    } catch (error) {
      throw new Error(`Record line ${index + 1}: ${error instanceof Error ? error.message : error}`, { cause: error });
    }
  }
  return records;
}

export function requestedLookups({ units }: Annotation) {
  return [...allUnits(units)].flatMap((unit) =>
    "lookup" in unit && unit.lookup ? [{ span: unit.span, forms: unit.lookup }] : []);
}

export function readLookups(path: string, input: Input) {
  const bytes = readFileSync(path);
  const records = readRecords(bytes);
  const texts = new Set(input.samples.map(({ text }) => text));
  const lexicon = lexiconVersion(input);
  const lookups = new Map<string, ReturnType<typeof requestedLookups>>();
  for (const { annotation } of records.values()) {
    if (!texts.has(annotation.text) || annotation.by?.prompt !== promptVersion || annotation.by.lexicon !== lexicon) {
      throw new Error("Expected first-pass records from this input's dictionary, texts and prompt");
    }
    const requests = requestedLookups(annotation);
    if (requests.length) lookups.set(annotation.text, requests);
  }
  const requests: LookupRequests = lookups;
  return { lookups: requests, digest: hash(bytes) };
}

export function applyLookupPass(before: Map<string, AnnotationRecord>, after: Map<string, AnnotationRecord>) {
  const missing = [...before.values()].filter(({ key, annotation }) =>
    requestedLookups(annotation).length && !after.has(key)).map(({ key }) => key);
  for (const [key, { annotation }] of after) {
    const previous = before.get(key)?.annotation;
    const requests = previous && requestedLookups(previous);
    if (!requests?.length || !previous?.by?.prompt || annotation.by?.prompt !== `${previous.by.prompt}-lookup`
        || annotation.by.lexicon !== previous.by.lexicon
        || annotation.by.lookupFrom !== lookupDigest(requests)) {
      throw new Error(`Second-pass record does not match a first-pass request: ${key}`);
    }
  }
  return { missing, records: new Map([...before, ...after]) };
}
