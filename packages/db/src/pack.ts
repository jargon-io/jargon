import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { schemaVersion } from "./versions.ts";

export const packManifestFile = "manifest.json";
export const packCopySuffix = ".copy.zst";
const digestPattern = /^[0-9a-f]{64}$/;

export interface PackDependency {
  id: string;
  contentHash: string;
}

export interface PackMetadata {
  id: string;
  version: string;
  license: string;
  dependencies: readonly PackDependency[];
}

export interface PackSource {
  id: string;
  name: string;
  version: string;
  url: string;
  license: string;
  licenseUrl: string;
  attribution: string;
  language: string | null;
  corpus: string | null;
  producer?: {
    task: string;
    readerLanguage: string | null;
    model: string;
    modelName: string;
    provider: string | null;
    harness: string | null;
    parameters: Record<string, unknown> | null;
  };
}

export interface PackManifest extends PackMetadata {
  schemaVersion: string;
  sources: PackSource[];
  rowCounts: Record<string, number>;
  size: number;
  files: Record<string, string>;
  contentHash: string;
}

/** Hashes the manifest's metadata and member digests in the order written. */
export function packContentHash(manifest: Omit<PackManifest, "contentHash">): string {
  return createHash("sha256").update(JSON.stringify(manifest)).digest("hex");
}

export function isPackDependency(value: unknown): value is PackDependency {
  return typeof value === "object" && value !== null && "id" in value && "contentHash" in value &&
    typeof value.id === "string" && value.id.length > 0 &&
    typeof value.contentHash === "string" && digestPattern.test(value.contentHash);
}

export async function readPackManifest(directory: string): Promise<PackManifest> {
  const manifest = JSON.parse(await readFile(join(directory, packManifestFile), "utf8")) as PackManifest | null;
  if (typeof manifest?.schemaVersion !== "string") throw new Error("Pack manifest requires a schemaVersion");
  if (manifest.schemaVersion !== schemaVersion) {
    throw new Error(`Dataset schema ${manifest.schemaVersion} differs from the required schema ${schemaVersion}`);
  }
  const { contentHash, ...content } = manifest;
  if (typeof manifest.id !== "string" || !manifest.id || typeof manifest.version !== "string" || typeof manifest.license !== "string" ||
      !Array.isArray(manifest.dependencies) || !Array.isArray(manifest.sources) ||
      !manifest.sources.every((source) => typeof source?.id === "string" && source.id.length > 0) ||
      !manifest.files || typeof manifest.files !== "object" ||
      !manifest.rowCounts || typeof manifest.rowCounts !== "object" ||
      !Number.isSafeInteger(manifest.size) || manifest.size < 1 ||
      contentHash !== packContentHash(content)) {
    throw new Error("Invalid pack manifest or content hash");
  }
  if (!manifest.dependencies.every(isPackDependency)) {
    throw new Error(`Pack ${manifest.id} dependencies must each specify an ID and a SHA-256 content hash`);
  }
  return manifest;
}

/** Checks the manifest's member names and compressed size before opening a database connection. */
export async function checkPackFiles(directory: string, manifest: PackManifest, tables: ReadonlySet<string>): Promise<void> {
  if (Object.keys(manifest.files).length !== tables.size || Object.keys(manifest.rowCounts).length !== tables.size) {
    throw new Error("Pack COPY files differ from the manifest");
  }
  let size = 0;
  for (const table of tables) {
    const file = table + packCopySuffix;
    const digest = manifest.files[file];
    const rows = manifest.rowCounts[table];
    if (typeof digest !== "string" || !digestPattern.test(digest) ||
        rows === undefined || !Number.isSafeInteger(rows) || rows < 1) {
      throw new Error(`Invalid pack manifest entry for ${file}`);
    }
    size += (await stat(join(directory, file))).size;
  }
  if (size !== manifest.size) throw new Error("Pack COPY size differs from the manifest");
}
