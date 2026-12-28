import { parseArgs } from "node:util";
import { buildEmbeddingsPack } from "./pack.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true, options: { distribution: { type: "string" }, supplement: { type: "string" } },
});
const [output, ...inputs] = positionals;
const lexicon = values.supplement ? undefined : inputs.shift();
const [corpus, vectors, ...extra] = inputs;
if (!output || (!values.supplement && !lexicon) || !corpus || !vectors || extra.length) {
  throw new Error("usage: pnpm pack:embeddings <output> <lexicon> <sentence pack> <vectors.gz> [--distribution URL]\n" +
    "       pnpm pack:embeddings <output> <optional sentence pack> <vectors.gz> --supplement <base embeddings pack> [--distribution URL]");
}
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
const result = await buildEmbeddingsPack(url, output, lexicon, corpus, vectors, values.distribution, values.supplement);
console.log(`Word sense vectors: ${result.indexedSenses}/${result.senses}`);
console.log(`Sentence vectors: ${result.indexedSentences}/${result.sentences}`);
console.log(result.manifest.contentHash);
