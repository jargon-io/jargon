import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { connect, schemaVersion } from "@jargon/db";
import {
  copyColumns, createDatasetSchema, deferConstraints, ensureVector, packContentHash, packCopySuffix, packManifestFile, tables, writeCopy,
  type Db, type PackManifest, type PackMetadata, type PackSource,
} from "@jargon/db/build";

export type { PackManifest, PackMetadata } from "@jargon/db/build";

/** Builds a pack in a temporary schema. Foreign keys into dependencies are checked at load. */
export async function buildPack(
  url: string, directory: string, metadata: PackMetadata, ingest: (db: Db) => Promise<void>,
): Promise<PackManifest> {
  const sql = connect(url);
  try {
    await ensureVector(sql);
    return await sql.begin(async (db) => {
      const schema = `jargon_pack_${randomUUID().replaceAll("-", "")}`;
      await createDatasetSchema(db, schema);
      if (metadata.dependencies.length) {
        const foreignKeys = await db<{ table: string; name: string }[]>`
          SELECT t.relname AS "table", c.conname AS name FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
          WHERE c.connamespace = current_schema()::regnamespace AND c.contype = 'f'`;
        for (const { table, name } of foreignKeys) {
          await db`ALTER TABLE ${db(table)} DROP CONSTRAINT ${db(name)}`;
        }
      }
      const restore = await deferConstraints(db);
      await ingest(db);
      await restore();
      const manifest = await writePack(db, directory, metadata);
      await db`DROP SCHEMA ${db(schema)} CASCADE`;
      return manifest;
    });
  } finally {
    await sql.end();
  }
}

/** Writes a populated dataset schema to a new directory from a stable transaction snapshot. */
export async function writePack(db: Db, directory: string, metadata: PackMetadata): Promise<PackManifest> {
  await mkdir(directory);
  try {
    const sourceRows = await db<(Omit<PackSource, "producer"> & { producer: PackSource["producer"] | null })[]>`
      SELECT s.id, s.name, s.version, s.url, s.license, s.license_url AS "licenseUrl", s.attribution, s.language, s.corpus,
        CASE WHEN p.model IS NOT NULL THEN jsonb_build_object(
          'task', p.task, 'readerLanguage', p.reader_language, 'model', p.model, 'modelName', p.model_name,
          'provider', p.provider, 'harness', p.harness, 'parameters', p.parameters
        ) END AS producer
      FROM source s LEFT JOIN producer p ON p.source_id = s.id ORDER BY s.id`;
    const sources = sourceRows.map(({ producer, ...source }) => producer ? { ...source, producer } : source);
    const rowCounts: Record<string, number> = {};
    const files: Record<string, string> = {};
    let size = 0;
    for (const table of tables) {
      const [count] = await db<{ rows: number }[]>`SELECT count(*) AS rows FROM ${db(table)}`;
      const rows = Number(count?.rows ?? 0);
      if (rows === 0) continue;
      const columns = await copyColumns(db, table);
      const keys = await db<{ name: string }[]>`
        SELECT quote_ident(a.attname) AS name FROM pg_index i
        JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey::int2[])
        WHERE i.indrelid = ${table}::regclass AND i.indisprimary
        ORDER BY array_position(i.indkey::int2[], a.attnum)`;
      if (!keys.length) throw new Error(`${table} has no primary key to order its rows by`);
      const names = columns.map(({ sqlName }) => sqlName);
      const file = table + packCopySuffix;
      const path = join(directory, file);
      await writeCopy(db, `SELECT ${names.join(", ")} FROM ${table} ORDER BY ${keys.map(({ name }) => name).join(", ")}`, path);
      const hash = createHash("sha256");
      for await (const chunk of createReadStream(path)) {
        hash.update(chunk as Buffer);
        size += (chunk as Buffer).length;
      }
      files[file] = hash.digest("hex");
      rowCounts[table] = rows;
    }
    if (!Object.keys(rowCounts).length) throw new Error("Cannot write an empty pack");
    const { id, version, license, dependencies } = metadata;
    const contents = { id, version, license, dependencies, schemaVersion, sources: [...sources], rowCounts, size, files };
    const manifest = { ...contents, contentHash: packContentHash(contents) };
    await writeFile(join(directory, packManifestFile), JSON.stringify(manifest, null, 2) + "\n");
    return manifest;
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
