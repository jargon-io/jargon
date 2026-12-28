import { parseArgs } from "node:util";
import { buildEmbeddingsPack } from "./pack.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true, options: { distribution: { type: "string" }, supplement: { type: "string" } },
});
const [output, lexicon, corpus, vectors, ...extra] = positionals;
if (!output || !lexicon || !corpus || !vectors || extra.length) {
  throw new Error("usage: pnpm pack:embeddings <new pack directory> <lexicon pack> <sentence pack> <vectors.gz> [--distribution URL] [--supplement <base embeddings pack>]");
}
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
const result = await buildEmbeddingsPack(url, output, lexicon, corpus, vectors, values.distribution, values.supplement);
console.log(`Word sense vectors: ${result.indexedSenses}/${result.senses}`);
console.log(`Sentence vectors: ${result.indexedSentences}/${result.sentences}`);
console.log(result.manifest.contentHash);
