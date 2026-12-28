import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { schemaVersion } from "@jargon/db";
import { copyColumns, packManifestFile, tables, writeCopy, type Db } from "@jargon/db/build";

export interface PackMetadata {
  id: string;
  version: string;
  license: string;
  dependencies: readonly string[];
}

interface PackSource {
  id: string;
  name: string;
  version: string;
  url: string;
  license: string;
  licenseUrl: string;
  attribution: string;
}

export interface PackManifest extends PackMetadata {
  schemaVersion: string;
  sources: PackSource[];
  rowCounts: Record<string, number>;
  size: number;
  contentHash: string;
}

/** Writes a populated dataset schema to a new directory. Read the source rows in one transaction. */
export async function writePack(db: Db, directory: string, metadata: PackMetadata): Promise<PackManifest> {
  await mkdir(directory);
  try {
    const sources = await db<PackSource[]>`
      SELECT id, name, version, url, license, license_url AS "licenseUrl", attribution FROM source ORDER BY id`;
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
      const file = table + ".copy.zst";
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
    const contents = { id, version, license, dependencies, schemaVersion, sources: [...sources], rowCounts, size };
    const contentHash = createHash("sha256").update(JSON.stringify({ ...contents, files })).digest("hex");
    const manifest = { ...contents, contentHash };
    await writeFile(join(directory, packManifestFile), JSON.stringify(manifest, null, 2) + "\n");
    return manifest;
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
