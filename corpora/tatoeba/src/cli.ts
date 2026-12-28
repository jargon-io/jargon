import { resolve } from "node:path";
import { buildTatoebaPack } from "./pack.ts";

const [output, explicitOutput, ...extra] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
if (!output || extra.length) throw new Error("usage: pnpm pack:tatoeba <new pack directory> [<new explicit pack directory>]");
if (!url) throw new Error("DATABASE_URL is required");
const manifest = await buildTatoebaPack(url, resolve(output), {
  directory: process.env.JARGON_SOURCE_DIR,
  mirror: process.env.JARGON_SOURCE_MIRROR,
  explicitOutput: explicitOutput && resolve(explicitOutput),
});
console.log(manifest.contentHash);
