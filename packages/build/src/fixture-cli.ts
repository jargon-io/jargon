import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadDataset } from "@jargon/db";
import { buildFixture } from "./fixture.ts";

const [input, output] = process.argv.slice(2);
if (!input) throw new Error("usage: fixture <input directory> [new pack directory]");
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
const directory = output ? resolve(process.env.INIT_CWD ?? process.cwd(), output) : join(await mkdtemp(join(tmpdir(), "jargon-")), "pack");
await buildFixture(url, resolve(input), directory);
console.error(`Fixture pack: ${directory}`);
const dataset = await loadDataset(url, directory, {
  maintenanceWorkMem: "64MB",
  keep: process.env.JARGON_KEEP ? Number(process.env.JARGON_KEEP) : false,
});
console.log(dataset.id);
