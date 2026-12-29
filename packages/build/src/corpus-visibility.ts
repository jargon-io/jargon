import type { PackManifest } from "@jargon/db/build";
import tatoebaExclusions from "./embeddings/tatoeba-exclusions.json" with { type: "json" };

/** Older Tatoeba exports lack visibility metadata. These exclusions apply to the snapshot they describe. */
export function tatoebaExcludedRefs(pack: PackManifest): string[] {
  const { source, version, refs } = tatoebaExclusions;
  return pack.sources.some((entry) => entry.id === source && entry.version === version) ? refs.map(String) : [];
}
