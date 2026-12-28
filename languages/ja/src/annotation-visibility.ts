import { type PackManifest } from "@jargon/build";
import tatoebaExclusions from "../../../packages/build/src/embeddings/tatoeba-exclusions.json" with { type: "json" };

export function excludedRefs(pack: PackManifest): string[] {
  const { source, version, refs } = tatoebaExclusions;
  return pack.sources.some((entry) => entry.id === source && entry.version === version) ? refs.map(String) : [];
}
