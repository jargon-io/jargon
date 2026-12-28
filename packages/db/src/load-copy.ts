import { join } from "node:path";
import { copyColumns, type Db } from "./dataset.ts";
import { readCopy } from "./export.ts";
import { packCopySuffix, type PackManifest } from "./pack.ts";
import { tables } from "./schema.ts";

export interface PackInput {
  directory: string;
  files: ReadonlySet<string>;
  manifest: PackManifest | undefined;
}

type CopyColumn = Awaited<ReturnType<typeof copyColumns>>[number];
export type PackTables = Map<string, CopyColumn[]>;

export function stagedTable(table: string): string {
  return `pg_temp.pack_${table}`;
}

/** Copies either straight into the dataset or into one pack's empty staging tables. */
export async function copyPack(db: Db, pack: PackInput, log?: (line: string) => void, stage = false): Promise<PackTables> {
  const loaded: PackTables = new Map();
  const { directory, manifest } = pack;
  for (const table of tables) {
    if (!pack.files.has(table)) continue;
    const columns = await copyColumns(db, table);
    const names = columns.map(({ sqlName }) => sqlName);
    const target = stage ? stagedTable(table) : table;
    if (stage) await db.unsafe(`CREATE TEMP TABLE ${target} ON COMMIT DROP AS SELECT ${names.join(", ")} FROM ${table} WITH NO DATA`);
    log?.(stage ? `load: ${manifest!.id}/${table}` : `load: ${table}`);
    const file = table + packCopySuffix;
    await readCopy(db, target, names, join(directory, file), manifest?.files[file]);
    if (manifest) {
      const [count] = await db<{ rows: number }[]>`SELECT count(*) AS rows FROM ${db.unsafe(target)}`;
      if (count?.rows !== manifest.rowCounts[table]) throw new Error(`Pack ${manifest.id} row count differs from the manifest for ${table}`);
    }
    loaded.set(table, columns);
  }
  if (manifest) {
    const sourceTable = stage ? stagedTable("source") : "source";
    const sources = loaded.has("source") ? await db<{ id: string }[]>`SELECT id FROM ${db.unsafe(sourceTable)}` : [];
    const declared = new Set(manifest.sources.map(({ id }) => id));
    if (sources.length !== declared.size || sources.some(({ id }) => !declared.delete(id))) {
      throw new Error(`Pack ${manifest.id} source rows differ from the manifest`);
    }
  }
  return loaded;
}

export async function resetIdentities(db: Db, loaded: PackTables): Promise<void> {
  for (const [table, columns] of loaded) {
    for (const { name } of columns.filter(({ identity }) => identity)) {
      await db`SELECT setval(pg_get_serial_sequence(${table}, ${name}), max(${db(name)})) FROM ${db(table)}`;
    }
  }
}
