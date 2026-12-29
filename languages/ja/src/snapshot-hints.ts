import { createReadStream } from "node:fs";
import { createGunzip } from "node:zlib";
import { lfLines } from "@jargon/build";
import { tokenSpans, type Sample, type Token } from "./annotation.ts";

type SnapshotToken = [surface: string, pos: string, lemma: string, lexicalForm: string,
  reading: string, lemmaReading: string, inflectionClass: string, inflection: string];

export async function snapshotHints(path: string, samples: Pick<Sample, "corpus" | "sourceRef" | "text">[]) {
  const selected = new Map(samples.map((sample) => [sample.sourceRef, sample]));
  const hints = new Map<string, Token[]>();
  let header = false;
  for await (const line of lfLines(createReadStream(path).compose(createGunzip()))) {
    if (!header) {
      const meta = JSON.parse(line) as { kind?: string; analyzer?: string; dictionary?: string } | null;
      if (meta?.kind !== "meta" || typeof meta.analyzer !== "string" || !meta.analyzer
        || typeof meta.dictionary !== "string" || !meta.dictionary) {
        throw new Error("Expected an analyzed Tatoeba snapshot");
      }
      header = true;
      continue;
    }
    const row = JSON.parse(line) as { id: number; text: string; tokens?: SnapshotToken[] } | null;
    if (!row || !Number.isSafeInteger(row.id) || typeof row.text !== "string") {
      throw new Error("Expected a Tatoeba snapshot row with an integer ID and text");
    }
    const { id, text, tokens } = row;
    const ref = String(id);
    const sample = selected.get(ref);
    if (!sample) continue;
    if (hints.has(ref)) throw new Error(`Duplicate snapshot row for sentence ${ref}`);
    if (sample.text !== text) throw new Error(`Snapshot text differs from the pack for sentence ${ref}`);
    if (!Array.isArray(tokens) || !tokens.length || tokens.some((token) =>
      !Array.isArray(token) || token.length !== 8 || token.some((field) => typeof field !== "string"))) {
      throw new Error(`Invalid snapshot tokens for sentence ${ref}`);
    }
    const mapped = tokens.map(([surface, pos, lemma, , reading, lemmaReading, , inflection], position): Token => ({
      position, surface, pos: pos || null, reading: reading || null, inflection: inflection || null,
      lemma: lemma || undefined, lemmaReading: lemmaReading || undefined,
    }));
    tokenSpans({ ...sample, tokens: mapped });
    hints.set(ref, mapped);
  }
  const missing = samples.filter(({ sourceRef }) => !hints.has(sourceRef));
  if (missing.length) {
    throw new Error(`Snapshot hints missing for ${missing.length} sentences, starting with ${missing[0]!.sourceRef}`);
  }
  return hints;
}
