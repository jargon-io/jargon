import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { analyzeDataset, connect, copyColumns, createDatasetSchema, deferConstraints, ensureVector } from "./dataset.ts";
import { readCopy } from "./export.ts";
import { buildSchema, datasetId, datasetSchema, datasetsKept, finishDataset, hasDataset, pruneDatasets, publishDataset, type FinishOptions, type Published } from "./finish.ts";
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

/**
 * Loads a directory of per-table binary COPY streams compressed with zstd.
 * A pack declares the schema version in its manifest. For bare COPY files, pass the version explicitly.
 * Each file uses its table's writable column order. Omitted tables start empty.
 */
export async function loadDataset(url: string, directory: string, options: LoadOptions = {}): Promise<Published> {
  if (options.schemaVersion !== undefined) requireSchema(options.schemaVersion);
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
  if (!manifest && options.schemaVersion === undefined) throw new Error("A schema version is required for bare COPY files");
  if (files.size === 0) throw new Error(`No dataset COPY files in ${directory}`);
  if (manifest) await checkPackFiles(directory, manifest, files);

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
      const restore = await deferConstraints(db);
      for (const table of tables) {
        if (!files.has(table)) continue;
        const columns = await copyColumns(db, table);
        options.log?.(`load: ${table}`);
        const file = table + packCopySuffix;
        await readCopy(db, table, columns.map(({ sqlName }) => sqlName), join(directory, file), manifest?.files[file]);
        if (manifest) {
          const [count] = await db<{ rows: number }[]>`SELECT count(*) AS rows FROM ${db(table)}`;
          if (count?.rows !== manifest.rowCounts[table]) throw new Error(`Pack row count differs from the manifest for ${table}`);
        }
        for (const { name } of columns.filter(({ identity }) => identity)) {
          await db`SELECT setval(pg_get_serial_sequence(${table}, ${name}), max(${db(name)})) FROM ${db(table)}`;
        }
      }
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
