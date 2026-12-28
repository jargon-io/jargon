import { pipeline } from "node:stream/promises";
import { type Db, insertSource, readPackManifest } from "@jargon/db/build";
import { buildPack } from "../pack.ts";
import { type EmbeddingText, readEmbeddingInputs } from "./input.ts";
import { license, model, readVectors, textKey } from "./vectors.ts";

const baseId = "embeddings";
const modelUrl = "https://openrouter.ai/google/gemini-embedding-2";
const licenseUrl = "https://creativecommons.org/licenses/by-sa/4.0/";
const copyHeader = Buffer.from("PGCOPY\n\xff\r\n\0\0\0\0\0\0\0\0\0", "latin1");
const copyEnd = Buffer.from([0xff, 0xff]);

async function copyVectors(
  db: Db, kind: "sense" | "sentence", sourceId: string, rows: (EmbeddingText & { key: string })[], vectors: ReadonlyMap<string, Buffer>,
) {
  let inserted = 0;
  const sourceBytes = Buffer.from(sourceId);
  // pgvector's binary halfvec is the dimension, an unused int16, then the
  // big-endian float16 elements. Stream the same values as a cast to halfvec.
  const embeddingBytes = 4 + 2 * model.dimensions;
  const rowBytes = 2 + 3 * 4 + 4 + sourceBytes.length + embeddingBytes;
  const rowsPerChunk = 512;
  function* chunks() {
    yield copyHeader;
    let block = Buffer.allocUnsafe(rowBytes * rowsPerChunk);
    let offset = 0;
    for (const { id, key } of rows) {
      const vector = vectors.get(key);
      if (!vector) continue;
      offset = block.writeInt16BE(3, offset);
      offset = block.writeInt32BE(4, offset);
      offset = block.writeInt32BE(id, offset);
      offset = block.writeInt32BE(sourceBytes.length, offset);
      offset += sourceBytes.copy(block, offset);
      offset = block.writeInt32BE(embeddingBytes, offset);
      offset = block.writeUInt16BE(model.dimensions, offset);
      offset = block.writeUInt16BE(0, offset);
      const values = new DataView(block.buffer, block.byteOffset + offset, embeddingBytes - 4);
      for (let i = 0; i < model.dimensions; i++) values.setFloat16(i * 2, vector.readInt8(i) / 127);
      offset += embeddingBytes - 4;
      inserted++;
      if (offset === block.length) {
        yield block;
        block = Buffer.allocUnsafe(block.length);
        offset = 0;
      }
    }
    if (offset) yield block.subarray(0, offset);
    yield copyEnd;
  }
  const writable = await db.unsafe(`COPY ${kind}_vector (${kind}_id, source_id, embedding) FROM STDIN (FORMAT binary)`).writable();
  await pipeline(chunks(), writable);
  return inserted;
}

export async function buildEmbeddingsPack(
  url: string, output: string, lexicon: string | undefined, corpus: string, file: string, distribution = modelUrl, supplement?: string,
) {
  if (!supplement && !lexicon) throw new Error("Expected a lexicon pack for the base embeddings");
  const inputs = await readEmbeddingInputs(url, supplement ? undefined : lexicon, corpus);
  const sourceId = supplement ? "embeddings-explicit" : baseId;
  if (supplement) {
    const base = await readPackManifest(supplement);
    if (base.id !== baseId) throw new Error("Expected the base embeddings pack");
    // The base builder records its lexicon first and its sentence pack second.
    const [, baseCorpus] = base.dependencies;
    if (!baseCorpus || inputs.corpus.id === base.id || !inputs.corpus.dependencies.some(
      ({ id, contentHash }) => id === baseCorpus.id && contentHash === baseCorpus.contentHash,
    )) {
      throw new Error("The supplement must depend on the sentence pack used by the base embeddings");
    }
    inputs.dependencies.push({ id: base.id, contentHash: base.contentHash });
  }
  const senses = inputs.senses.map((row) => ({ ...row, key: textKey(row.text) }));
  const sentences = inputs.sentences.map((row) => ({ ...row, key: textKey(row.text) }));
  const wanted = new Set<string>();
  for (const rows of [senses, sentences]) for (const { key } of rows) wanted.add(key);
  const { kept, made, sha256 } = await readVectors(file, wanted);
  let indexedSenses = 0;
  let indexedSentences = 0;
  const manifest = await buildPack(url, output, { id: sourceId, version: made, license, dependencies: inputs.dependencies }, async (db) => {
    await insertSource(db, [
      sourceId, `Search by meaning · ${model.name}`, "Jargon", made, modelUrl, distribution, sha256, license, licenseUrl,
      `Word sense and sentence embeddings made with Google's ${model.name} (${model.id}) on ${made}.`,
    ], { language: null, corpus: null }, {
      kind: "model", task: "search-by-meaning", model: model.id, modelName: model.name, provider: "OpenRouter",
      method: "Text embeddings for search", methodVersion: "1", ranAt: made,
      given: "The word sense's headword, reading and glosses, or the sentence's own text.",
      parameters: { dimensions: model.dimensions, input: model.documentPrefix + "{{text}}" },
    });
    if (!supplement) indexedSenses = await copyVectors(db, "sense", sourceId, senses, kept);
    indexedSentences = await copyVectors(db, "sentence", sourceId, sentences, kept);
    if (!supplement) await db`INSERT INTO semantic_index (id, source_id, model, dimensions, query_prefix, document_prefix, distribution,
      senses, indexed, sentences, sentences_indexed, grammar_points, grammar_points_indexed)
      VALUES (1, ${sourceId}, ${model.id}, ${model.dimensions}, ${model.queryPrefix}, ${model.documentPrefix}, ${distribution},
        ${senses.length}, ${indexedSenses}, ${sentences.length}, ${indexedSentences}, 0, 0)`;
  });
  return { manifest, senses: senses.length, indexedSenses, sentences: sentences.length, indexedSentences };
}
