import { resolve } from "node:path";
import { buildSpeechPack } from "./pack.ts";

const [output, tatoeba, ...extra] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
if (!output || !tatoeba || extra.length) {
  throw new Error("usage: pnpm pack:speech <new pack directory> <built Tatoeba pack directory>");
}
if (!url) throw new Error("DATABASE_URL is required");
const { manifest, counts } = await buildSpeechPack(url, resolve(output), resolve(tatoeba), {
  directory: process.env.JARGON_SOURCE_DIR,
  mirror: process.env.JARGON_SOURCE_MIRROR,
});
console.log(`Speech: ${counts.linked} linked, ${counts.outsideCorpus + counts.missing + counts.mismatch} omitted`);
console.log(`Omitted: ${counts.outsideCorpus} from other corpora, ${counts.missing} missing Tatoeba references, ${counts.mismatch} text or language mismatches`);
console.log(manifest.contentHash);
