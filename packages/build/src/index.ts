export function packageName(): string {
  return "@jargon/build";
}

export { buildPack, writePack, type PackManifest, type PackMetadata } from "./pack.ts";
export { CopyRows, insertSource, type Db } from "./rows.ts";
export { fetchPinned, readArchiveJson, type SourcePin } from "./sources.ts";
