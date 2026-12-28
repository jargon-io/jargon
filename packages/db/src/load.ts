import { readdir } from "node:fs/promises";
import { analyzeDataset, connect, createDatasetSchema, deferConstraints, ensureVector } from "./dataset.ts";
import { buildSchema, datasetId, datasetSchema, datasetsKept, finishDataset, hasDataset, pruneDatasets, publishDataset, type FinishOptions, type Published } from "./finish.ts";
import { idColumns, mergePacks } from "./load-packs.ts";
import { copyPack, resetIdentities, type PackInput } from "./load-copy.ts";
import { checkPackFiles, packCopySuffix, packManifestFile, readPackManifest, type PackManifest } from "./pack.ts";
import { tables } from "./schema.ts";
import { schemaVersion } from "./versions.ts";

export interface LoadOptions extends FinishOptions {
  schemaVersion?: string;
  keep?: number | false;
}

function requireSchema(version: string): void {
  if (version !== schemaVersion) {
    throw new Error(`Dataset schema ${version} differs from the required schema ${schemaVersion}`);
  }
}

async function readInput(directory: string): Promise<PackInput> {
  const files = new Set<string>();
  let manifest: PackManifest | undefined;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === packManifestFile && entry.isFile()) {
      manifest = await readPackManifest(directory);
      continue;
    }
    const table = entry.name.slice(0, -packCopySuffix.length);
    if (!entry.name.endsWith(packCopySuffix) || !entry.isFile() || !tables.includes(table)) {
      throw new Error(`Invalid dataset member ${entry.name}`);
    }
    files.add(table);
  }
  if (files.size === 0) throw new Error(`No dataset COPY files in ${directory}`);
  if (manifest) await checkPackFiles(directory, manifest, files);
  return { directory, files, manifest };
}

function orderPacks(inputs: PackInput[], version: string | undefined): PackInput[] {
  const byId = new Map<string, PackInput>();
  const sourceOwners = new Map<string, string>();
  for (const input of inputs) {
    const { manifest } = input;
    if (!manifest) {
      if (inputs.length > 1) throw new Error(`A pack manifest is required for ${input.directory} when loading multiple packs`);
      if (version === undefined) throw new Error("A schema version is required for bare COPY files");
      return inputs;
    }
    if (byId.has(manifest.id)) throw new Error(`Duplicate pack ID ${manifest.id}`);
    byId.set(manifest.id, input);
    for (const { id } of manifest.sources) {
      const owner = sourceOwners.get(id);
      if (owner !== undefined) throw new Error(`Duplicate source ${id} in packs ${owner} and ${manifest.id}`);
      sourceOwners.set(id, manifest.id);
    }
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const ordered: PackInput[] = [];
  function visit(id: string) {
    if (visited.has(id)) return;
    if (visiting.has(id)) throw new Error(`Pack dependency cycle at ${id}`);
    visiting.add(id);
    const input = byId.get(id)!;
    const dependencies = new Map(input.manifest!.dependencies.map((dependency) => [dependency.id, dependency.contentHash]));
    if (dependencies.size !== input.manifest!.dependencies.length) throw new Error(`Pack ${id} lists a dependency twice`);
    for (const requiredId of [...dependencies.keys()].sort()) {
      const required = byId.get(requiredId)?.manifest;
      const expectedHash = dependencies.get(requiredId)!;
      if (!required) throw new Error(`Pack ${id} requires missing pack ${requiredId} (${expectedHash})`);
      if (expectedHash !== required.contentHash) {
        throw new Error(`Pack ${id} requires ${requiredId} with content hash ${expectedHash}, found ${required.contentHash}`);
      }
      visit(requiredId);
    }
    visiting.delete(id);
    visited.add(id);
    ordered.push(input);
  }
  for (const id of [...byId.keys()].sort()) visit(id);
  return ordered;
}

/** Loads one or more packs as a single dataset. Bare COPY files require an explicit schema version. */
export async function loadDataset(url: string, directories: string | readonly string[], options: LoadOptions = {}): Promise<Published> {
  if (options.schemaVersion !== undefined) requireSchema(options.schemaVersion);
  const paths = typeof directories === "string" ? [directories] : directories;
  if (paths.length === 0) throw new Error("At least one pack directory is required");
  const packs = orderPacks(await Promise.all(paths.map(readInput)), options.schemaVersion);

  const { keep = datasetsKept, workers = 0, vectorIndexes = true } = options;
  if (keep !== false && (!Number.isSafeInteger(keep) || keep < 1)) throw new Error("keep must be a positive integer");
  if (!Number.isSafeInteger(workers) || workers < 0) throw new Error("workers must be a nonnegative integer");

  const sql = connect(url);
  try {
    await ensureVector(sql);
    const published = await sql.begin("isolation level read committed", async (db) => {
      // Every write, including publication, runs on the session holding the lock. A lost session rolls back the load.
      await db`SELECT pg_advisory_xact_lock(hashtext('jargon_build'))`;
      await db`SELECT set_config('maintenance_work_mem', ${options.maintenanceWorkMem ?? "1GB"}, true),
                     set_config('max_parallel_maintenance_workers', ${String(workers)}, true),
                     set_config('idle_in_transaction_session_timeout', '0', true)`;
      await createDatasetSchema(db, buildSchema);
      const ids = packs.length > 1 ? await idColumns(db) : [];
      const restore = await deferConstraints(db);
      const loaded = packs.length === 1 ? await copyPack(db, packs[0]!, options.log) : await mergePacks(db, packs, ids, options.log);
      await resetIdentities(db, loaded);
      await restore();
      const id = await datasetId(db, vectorIndexes);
      if (await hasDataset(db, id)) {
        // A repeated load leaves the published dataset's place in the registry unchanged.
        await db`DROP SCHEMA ${db(buildSchema)} CASCADE`;
        return { id, schema: datasetSchema(id), added: false };
      }
      await analyzeDataset(db);
      await finishDataset(db, options);
      return await publishDataset(db, id);
    });
    if (keep === false) return published;
    // Prune after commit so a reader of an old schema cannot roll back the completed load.
    try {
      await sql.begin("isolation level read committed", async (db) => {
        const [lock] = await db`SELECT pg_try_advisory_xact_lock(hashtext('jargon_build')) AS acquired`;
        if (!lock?.acquired) return;
        await db.unsafe("SET LOCAL lock_timeout = '250ms'");
        await pruneDatasets(db, keep, published.id);
      });
    } catch (error) {
      options.log?.(`load: could not prune old datasets: ${error instanceof Error ? error.message : String(error)}`);
    }
    return published;
  } finally {
    await sql.end();
  }
}
