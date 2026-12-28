import { resolve } from "node:path";
import { buildJapanesePacks } from "./pack.ts";

const [output, ...extra] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
if (!output || extra.length) throw new Error("usage: pnpm pack:ja <new pack directory>");
if (!url) throw new Error("DATABASE_URL is required");
const manifests = await buildJapanesePacks(url, resolve(output), {
  directory: process.env.JARGON_SOURCE_DIR,
  mirror: process.env.JARGON_SOURCE_MIRROR,
});
for (const manifest of manifests) console.log(`${manifest.id} ${manifest.contentHash}`);
