import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, test } from "vitest";
import { connect, Dictionary, loadDataset } from "@jargon/db";
import { insertSource } from "@jargon/db/build";
import { buildPack } from "../pack.ts";
import { buildEmbeddingsPack } from "./pack.ts";
import { model, textKey, writeVectors } from "./vectors.ts";

const adminUrl = process.env.JARGON_TEST_DATABASE_URL;

test.skipIf(!adminUrl)("loads optional vectors by exact text and keeps dependency IDs", async ({ onTestFinished }) => {
  const database = `embeddings_${randomUUID().replaceAll("-", "")}`;
  const admin = connect(adminUrl!);
  onTestFinished(async () => {
    try {
      await admin`DROP DATABASE IF EXISTS ${admin(database)} WITH (FORCE)`;
    } finally {
      await admin.end();
    }
  });
  await admin`CREATE DATABASE ${admin(database)}`;
  const connection = new URL(adminUrl!);
  connection.pathname = `/${database}`;
  const url = connection.href;
  await using dir = await mkdtempDisposable(join(tmpdir(), "jargon-embeddings-"));
  const words = join(dir.path, "words");
  const corpus = join(dir.path, "corpus");
  const output = join(dir.path, "embeddings");
  const vectors = join(dir.path, "vectors.gz");
  const filled = join(dir.path, "filled.gz");
  const metadata = { version: "1", license: "CC0-1.0", dependencies: [] };
  await buildPack(url, words, { id: "words", ...metadata }, async (db) => {
    await insertSource(db, ["words", "Words", "", "1", "", "", "", "CC0-1.0", "", ""], { language: null, corpus: null });
    await db.unsafe(`
      INSERT INTO lexeme (id, source_id, source_ref, language) VALUES (8, 'words', 'w', 'ja');
      INSERT INTO written_form (id, lexeme_id, source_id, text, script, position)
        VALUES (12, 8, 'words', '食べる', 'Jpan', 0);
      INSERT INTO reading (id, lexeme_id, source_id, text, language, system, position)
        VALUES (15, 8, 'words', 'たべる', 'ja', 'kana', 0);
      INSERT INTO reading_form (source_id, lexeme_id, reading_id, written_form_id)
        VALUES ('words', 8, 15, 12);
      INSERT INTO sense (id, lexeme_id, source_id, position) VALUES (24, 8, 'words', 0);
      INSERT INTO gloss (sense_id, source_id, language, text, position)
        VALUES (24, 'words', 'en', 'eat', 0), (24, 'words', 'en', 'consume', 1);
    `);
  });
  await buildPack(url, corpus, { id: "corpus", ...metadata }, async (db) => {
    await insertSource(db, ["corpus", "Corpus", "", "1", "", "", "", "CC0-1.0", "", ""], { language: null, corpus: null });
    await insertSource(db, ["tatoeba", "Tatoeba", "", "2026-12-05", "", "", "", "CC0-1.0", "", ""], { language: null, corpus: null });
    await db.unsafe(`
      INSERT INTO sentence (id, source_id, source_ref, language, text, license) VALUES
        (15, 'corpus', 's1', 'ja', 'ご飯を食べます。', 'CC0-1.0'),
        (16, 'corpus', 's2', 'en', 'I eat rice.', 'CC0-1.0'),
        (17, 'corpus', 's3', 'ja', '見出し', 'CC0-1.0'),
        (18, 'corpus', 's4', 'ja', '水を飲みます。', 'CC0-1.0'),
        (19, 'tatoeba', '5029', 'ja', '非表示の例文です。', 'CC0-1.0');
      INSERT INTO sentence_hidden (sentence_id, source_id, kind) VALUES (17, 'corpus', 'heading');
      INSERT INTO translation (sentence_id, translation_id, source_id) VALUES (15, 16, 'corpus');
    `);
  });
  const vector = Buffer.alloc(model.dimensions);
  vector.writeInt8(-64, 0);
  vector.writeInt8(127, 1);
  const made = "2026-12-05/2026-12-17";
  await writeVectors(vectors, made, new Map([
    [textKey("食べる【たべる】 eat; consume"), vector],
    [textKey("ご飯を食べます。"), vector],
    [textKey("I eat rice."), vector],
    [textKey("見出し"), vector],
    [textKey("水を飲みます！"), vector],
  ]));
  const fill = fileURLToPath(new URL("./fill.ts", import.meta.url));
  const mock = `data:text/javascript,${encodeURIComponent(`
    globalThis.fetch = async (url, options) => {
      const request = JSON.parse(options.body);
      if (url !== "https://openrouter.ai/api/v1/embeddings" ||
          JSON.stringify(request.input) !== JSON.stringify(["title: none | text: 水を飲みます。"])) {
        throw new Error("Unexpected embedding request");
      }
      console.log("mock embedding request");
      return Response.json({ data: [{ index: 0, embedding: Array(768).fill(1) }],
        usage: { prompt_tokens: 10, cost: 0.000002 } });
    };
  `)}`;
  const runFill = (...args: string[]) => promisify(execFile)(
    process.execPath, ["--import", mock, fill, words, corpus, vectors, ...args],
    { env: { ...process.env, DATABASE_URL: url, OPENROUTER_API_KEY: "test" } },
  );
  const dryRun = await runFill();
  expect(dryRun.stdout).toContain("1 missing texts.");
  expect(dryRun.stdout).not.toContain("mock embedding request");
  await expect(runFill(filled, "--budget", "0.0000001"))
    .rejects.toThrow("Budget is below the conservative cost allowance");
  expect((await runFill(filled, "--budget", "0.01")).stdout).toContain("Wrote 3 vectors.");
  const built = await buildEmbeddingsPack(url, output, words, corpus, vectors);
  expect(built).toMatchObject({ indexedSenses: 1, senses: 1, indexedSentences: 1, sentences: 2 });
  expect(built.manifest).toMatchObject({ version: made, sources: [{ version: made }] });
  const base = await loadDataset(url, [words, corpus], { keep: 2 });
  const indexed = await loadDataset(url, [output, corpus, words], { keep: 2 });
  const plain = connect(url, { schema: base.schema });
  const loaded = connect(url, { schema: indexed.schema });
  const dictionary = await Dictionary.open(url, { dataset: indexed.id });
  try {
    expect(await plain`SELECT count(*) FROM semantic_index`).toEqual([{ count: 0 }]);
    expect(await loaded`SELECT model, sentences_indexed FROM semantic_index`).toEqual([{ model: model.id, sentences_indexed: 1 }]);
    expect(await loaded`SELECT sense_id FROM sense_vector WHERE vector_dims(embedding) = 768`).toEqual([{ sense_id: 24 }]);
    expect(await loaded`SELECT sentence_id FROM sentence_vector WHERE vector_dims(embedding) = 768`).toEqual([{ sentence_id: 15 }]);
    expect(await loaded`SELECT ((embedding::vector)::real[])[1:2] AS components FROM sentence_vector`)
      .toEqual([{ components: [-0.50390625, 1] }]);
    const related = await dictionary.related("eat rice", new Int8Array(vector.buffer, vector.byteOffset, vector.length));
    expect(related).toMatchObject({
      available: true,
      hits: [{ sense: "eat; consume" }],
      sentences: [{ text: "ご飯を食べます。" }],
    });
    expect(related.sources).toContainEqual(expect.objectContaining({ id: "embeddings", version: made, license: "CC-BY-SA-4.0" }));
  } finally {
    await Promise.all([plain.end(), loaded.end(), dictionary.close()]);
  }
}, 60_000);
