import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { connect } from "@jargon/db";
import { copyColumns, createDatasetSchema, ensureVector, packCopySuffix, readCopy, type Db, type PackManifest } from "@jargon/db/build";

/** Read dependency rows without remapping their IDs into a dataset. */
export async function stagePackTable(db: Db, directory: string, manifest: PackManifest, table: string, target: string) {
  await db`CREATE TEMP TABLE ${db(target)} ON COMMIT DROP AS TABLE ${db(table)} WITH NO DATA`;
  const file = table + packCopySuffix;
  const digest = manifest.files[file];
  if (digest === undefined && manifest.rowCounts[table]) throw new Error(`Missing file for ${manifest.id}/${file}`);
  if (digest !== undefined) {
    const columns = await copyColumns(db, table);
    await readCopy(db, target, columns.map(({ sqlName }) => sqlName), join(directory, file), digest);
    const [count] = await db<{ count: number }[]>`SELECT count(*) FROM ${db(target)}`;
    if (Number(count?.count) !== manifest.rowCounts[table]) throw new Error(`Row count differs for ${manifest.id}/${file}`);
  }
  await db`ANALYZE ${db(target)}`;
}

export async function withPackSchema<T>(url: string, read: (db: Db) => Promise<T>): Promise<T> {
  const db = connect(url);
  try {
    await ensureVector(db);
    return await db.begin(async (tx) => {
      const schema = `jargon_input_${randomUUID().replaceAll("-", "")}`;
      await createDatasetSchema(tx, schema);
      const result = await read(tx);
      await tx`DROP SCHEMA ${tx(schema)} CASCADE`;
      return result;
    });
  } finally {
    await db.end();
  }
}
