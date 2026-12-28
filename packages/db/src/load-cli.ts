import { resolve } from "node:path";
import { loadDataset } from "./load.ts";
import { schemaVersion } from "./versions.ts";

const [directory, version] = process.argv.slice(2);
if (directory === "--schema-version") {
  console.log(schemaVersion);
} else {
  if (!directory || !version) throw new Error("usage: dataset:load <copy directory> <schema version>");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  const { id } = await loadDataset(url, resolve(process.env.INIT_CWD ?? process.cwd(), directory), {
    schemaVersion: version,
    log: (line) => console.error(line),
    maintenanceWorkMem: process.env.JARGON_INDEX_MEMORY || undefined,
    workers: Number(process.env.JARGON_INDEX_WORKERS ?? 0),
    vectorIndexes: process.env.JARGON_VECTOR_INDEXES !== "no",
    keep: process.env.JARGON_KEEP ? Number(process.env.JARGON_KEEP) : undefined,
  });
  console.log(id);
}
