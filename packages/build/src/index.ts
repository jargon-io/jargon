export function packageName(): string {
  return "@jargon/build";
}

export { writePack, type PackManifest, type PackMetadata } from "./pack.ts";
