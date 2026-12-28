import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { loadDataset } from "./load.ts";
import { packManifestFile } from "./pack.ts";
import { schemaVersion } from "./versions.ts";

async function pathInfo(path: string) {
  try {
    return await stat(path);
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code !== "ENOENT" && code !== "ENOTDIR") throw error;
  }
}

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === "--schema-version") {
  console.log(schemaVersion);
} else {
  const cwd = process.env.INIT_CWD ?? process.cwd();
  const selection = process.env.JARGON_PACKS;
  let version: string | undefined;
  let directories: string[];
  if (selection !== undefined) {
    if (args.length > 1) throw new Error("usage with JARGON_PACKS: dataset:load [directory of packs]");
    const names = selection.split(",").map((name) => name.trim());
    if (!names.every((name) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name))) {
      throw new Error("JARGON_PACKS requires a comma-separated list of pack directory names");
    }
    directories = names.map((name) => resolve(cwd, args[0] ?? ".", name));
  } else {
    if (!args.length) throw new Error("usage: dataset:load <pack directories...> or <COPY directory> <schema version>");
    directories = args.map((path) => resolve(cwd, path));
    if (args.length === 2 && !await pathInfo(directories[1]!) && (await pathInfo(directories[0]!))?.isDirectory() &&
        !await pathInfo(resolve(directories[0]!, packManifestFile))) {
      version = args[1];
      directories.pop();
    }
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  const { id } = await loadDataset(url, directories, {
    schemaVersion: version,
    log: (line) => console.error(line),
    maintenanceWorkMem: process.env.JARGON_INDEX_MEMORY || undefined,
    workers: Number(process.env.JARGON_INDEX_WORKERS ?? 0),
    vectorIndexes: process.env.JARGON_VECTOR_INDEXES !== "no",
    keep: process.env.JARGON_KEEP ? Number(process.env.JARGON_KEEP) : undefined,
  });
  console.log(id);
}
