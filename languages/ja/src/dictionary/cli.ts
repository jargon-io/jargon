import { resolve } from "node:path";
import { buildJapanesePack } from "./pack.ts";

const [output, ...extra] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
if (!output || extra.length) throw new Error("usage: pnpm pack:ja <new pack directory>");
if (!url) throw new Error("DATABASE_URL is required");
const manifest = await buildJapanesePack(url, resolve(output), {
  directory: process.env.JARGON_SOURCE_DIR,
  mirror: process.env.JARGON_SOURCE_MIRROR,
});
console.log(manifest.contentHash);
