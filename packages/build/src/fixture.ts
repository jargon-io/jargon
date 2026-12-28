import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { connect, schemaVersion } from "@jargon/db";
import { copyColumns, createDatasetSchema, deferConstraints, ensureVector, tables } from "@jargon/db/build";
import { writePack, type PackManifest, type PackMetadata } from "./pack.ts";

async function readMetadata(directory: string): Promise<PackMetadata> {
  const path = join(directory, "pack.json");
  const metadata: unknown = JSON.parse(await readFile(path, "utf8"));
  if (!metadata || typeof metadata !== "object" ||
      !("id" in metadata) || typeof metadata.id !== "string" || !metadata.id ||
      !("version" in metadata) || typeof metadata.version !== "string" || !metadata.version ||
      !("license" in metadata) || typeof metadata.license !== "string" || !metadata.license) {
    throw new Error(`${path} requires a pack ID, version and license`);
  }
  if (!("schemaVersion" in metadata) || metadata.schemaVersion !== schemaVersion) {
    throw new Error(`${path} must declare the input schema version ${schemaVersion}`);
  }
  const dependencies = "dependencies" in metadata ? metadata.dependencies : [];
  if (!Array.isArray(dependencies) || !dependencies.every((item: unknown) => typeof item === "string")) {
    throw new Error(`${path} dependencies must be an array of strings`);
  }
  return { id: metadata.id, version: metadata.version, license: metadata.license, dependencies };
}

/** Reads pinned text COPY files and writes a binary pack using the local Postgres schema. */
export async function buildFixture(url: string, directory: string, output: string): Promise<PackManifest> {
  const metadata = await readMetadata(directory);
  const input = join(directory, "tables");
  const files = new Map<string, string>();
  for (const entry of await readdir(input, { withFileTypes: true })) {
    const table = entry.name.slice(0, -".copy".length);
    if (!entry.isFile() || !entry.name.endsWith(".copy") || !tables.includes(table)) {
      throw new Error(`Invalid fixture member ${entry.name}`);
    }
    files.set(table, join(input, entry.name));
  }
  if (!files.size) throw new Error(`No fixture COPY files in ${input}`);

  const sql = connect(url);
  try {
    await ensureVector(sql);
    return await sql.begin(async (db) => {
      const schema = `jargon_pack_${randomUUID().replaceAll("-", "")}`;
      await createDatasetSchema(db, schema);
      const restore = await deferConstraints(db);
      for (const [table, file] of files) {
        const columns = await copyColumns(db, table);
        const names = columns.map(({ sqlName }) => sqlName);
        const sink = await db.unsafe(`COPY ${table} (${names.join(", ")}) FROM STDIN`).writable();
        await pipeline(createReadStream(file), sink);
      }
      await restore();
      const manifest = await writePack(db, output, metadata);
      await db`DROP SCHEMA ${db(schema)} CASCADE`;
      return manifest;
    });
  } finally {
    await sql.end();
  }
}
