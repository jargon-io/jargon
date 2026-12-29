export function packageName(): string {
  return "@jargon/build";
}

export { buildPack, writePack, type PackManifest, type PackMetadata } from "./pack.ts";
export { copyColumns, packContentHash, packCopySuffix, readCopy, readPackManifest, type Producer } from "@jargon/db/build";
export { CopyRows, insertSource, type Db } from "./rows.ts";
export { fetchPinned, readArchiveJson, type SourcePin } from "./sources.ts";
export { stagePackTable, withPackSchema } from "./pack-input.ts";
export { tatoebaExcludedRefs } from "./corpus-visibility.ts";
export { lfLines } from "./lf-lines.ts";
