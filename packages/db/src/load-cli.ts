import { mkdtempDisposable, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadDataset } from "./load.ts";
import { downloadPacks } from "./pack-release.ts";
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

async function load(url: string, directories: string[], version?: string) {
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

async function main(args: string[]) {
  if (args.length === 1 && args[0] === "--schema-version") {
    console.log(schemaVersion);
    return;
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  const cwd = process.env.INIT_CWD ?? process.cwd();
  const names = process.env.JARGON_PACKS?.split(",").map((name) => name.trim());
  if (names && !names.every((name) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name))) {
    throw new Error("JARGON_PACKS requires a comma-separated list of pack directory names");
  }
  if (args[0] === "--release") {
    if (!names || args.length > 2) throw new Error("usage: JARGON_PACKS=<names> dataset:load --release [tag]");
    await using work = await mkdtempDisposable(join(tmpdir(), "jargon-packs-"));
    const directories = await downloadPacks(work.path, names, { tag: args[1], token: process.env.GITHUB_TOKEN });
    await load(url, directories);
    return;
  }
  if (names) {
    if (args.length > 1) throw new Error("usage with JARGON_PACKS: dataset:load [directory of packs]");
    await load(url, names.map((name) => resolve(cwd, args[0] ?? ".", name)));
    return;
  }
  if (!args.length) throw new Error("usage: dataset:load <pack directories...> or <COPY directory> <schema version>");
  const directories = args.map((path) => resolve(cwd, path));
  if (args.length === 2 && !await pathInfo(directories[1]!) && (await pathInfo(directories[0]!))?.isDirectory() &&
      !await pathInfo(resolve(directories[0]!, packManifestFile))) {
    await load(url, [directories[0]!], args[1]);
    return;
  }
  await load(url, directories);
}

await main(process.argv.slice(2));
