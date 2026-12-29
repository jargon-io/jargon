import { readFileSync } from "node:fs";
import { allUnits, hash, readRecords, type Annotation } from "@jargon/annotate";
import { lexiconVersion, lookupDigest, promptVersion, type Input, type LookupRequests } from "./annotation.ts";

export { readRecords };

type Records = ReturnType<typeof readRecords>;

export function requestedLookups({ units }: Pick<Annotation, "units">) {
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

export function applyLookupPass(before: Records, after: Records) {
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
