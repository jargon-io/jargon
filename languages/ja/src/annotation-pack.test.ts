import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hash } from "@jargon/annotate";
import { buildPack, insertSource, readPackManifest } from "@jargon/build";
import { connect, Dictionary, loadDataset } from "@jargon/db";
import { expect, test } from "vitest";
import { writeAnnotationPack } from "./annotation-pack.ts";
import { pickSample } from "./sample-coverage.ts";

test("sample covers frequent words first and breaks ties by length and ID", () => {
  const words = [{ id: 1, forms: ["猫"] }, { id: 2, forms: ["犬"] }, { id: 3, forms: ["鳥"] }];
  const sentences = [
    { id: 8, text: "鳥。" }, { id: 6, text: "犬と猫を見る。" }, { id: 5, text: "猫と犬。" },
    { id: 4, text: "猫と犬。" }, { id: 3, text: "猫。" },
  ];
  const first = pickSample(sentences, words, 2);
  expect(first).toEqual({ sample: [sentences[3], sentences[0]], eligible: 4, covered: 3 });
  expect(pickSample([...sentences].reverse(), words, 2)).toEqual(first);
});

const adminUrl = process.env.JARGON_TEST_DATABASE_URL;
const license = "CC0-1.0";
const metadata = (id: string) => ({ id, version: "fixture", license, dependencies: [] });
const source = (id: string) => [id, id, "Fixture", "fixture", "", "", "", license, "", ""];
const example = "猫、ん、キャット、猫カ1A％アウン・サン・ー゛。";

test.skipIf(!adminUrl)("loads stored annotations through both dependency packs", async () => {
  const directory = await mkdtemp(join(tmpdir(), "jargon-annotation-"));
  const ja = join(directory, "ja");
  const corpus = join(directory, "tatoeba");
  const annotations = join(directory, "tatoeba-annotations");
  const admin = connect(adminUrl!);
  const name = `annotation_${randomUUID().replaceAll("-", "")}`;
  const database = new URL(adminUrl!);
  database.pathname = `/${name}`;
  const url = database.href;
  let dictionary: Dictionary | undefined;
  try {
    await admin`CREATE DATABASE ${admin(name)}`;
    const buildWords = (output: string, revision?: "added table" | "changed sense") => buildPack(url, output, metadata("ja"), async (db) => {
      await insertSource(db, source("jmdict"), { language: "ja", corpus: null });
      await db`INSERT INTO lexeme (id, source_id, source_ref, language) VALUES (10, 'jmdict', '1', 'ja')`;
      await db`INSERT INTO written_form (source_id, lexeme_id, position, text, script) VALUES ('jmdict', 10, 0, '猫', 'Jpan')`;
      await db`INSERT INTO reading (source_id, lexeme_id, position, language, system, text)
        VALUES ('jmdict', 10, 0, 'ja', 'kana', 'ねこ'), ('jmdict', 10, 1, 'ja', 'kana', 'キャット')`;
      await db`INSERT INTO sense (id, source_id, lexeme_id, position) VALUES (40, 'jmdict', 10, ${revision === "changed sense" ? 1 : 0})`;
      await db`INSERT INTO gloss (source_id, sense_id, position, language, text) VALUES ('jmdict', 40, 0, 'en', 'cat')`;
      if (revision === "added table") {
        await db`INSERT INTO lexeme_frequency (source_id, lexeme_id, scheme, value) VALUES ('jmdict', 10, 'fixture', 1)`;
      }
    });
    await buildWords(ja);
    const words = await readPackManifest(ja);
    const sentences = await buildPack(url, corpus, metadata("tatoeba"), async (db) => {
      await insertSource(db, source("tatoeba"), { language: null, corpus: "tatoeba" });
      await db`INSERT INTO sentence (id, source_id, source_ref, language, text, license) VALUES
        (2, 'tatoeba', '2', 'ja', ${example}, ${license}), (3, 'tatoeba', '3', 'ja', ${example}, ${license}),
        (4, 'tatoeba', '4', 'ja', '犬。', ${license}), (5, 'tatoeba', '5', 'en', 'An animal.', ${license}),
        (8, 'tatoeba', '8', 'en', 'Three cats.', ${license}),
        (7, 'tatoeba', '7', 'ja', '猫猫猫。', ${license}), (6, 'tatoeba', '6', 'ja', '猫！', ${license})`;
      await db`INSERT INTO translation (source_id, sentence_id, translation_id) VALUES
        ('tatoeba', 3, 5), ('tatoeba', 4, 5), ('tatoeba', 6, 5), ('tatoeba', 7, 8)`;
    });
    const by = { model: "test/model-1", prompt: "fixture", lexicon: `ja@${words.contentHash}` };
    const part = (start: number, end: number) => ({ span: [start, end], entry: "jmdict/1", sense: 1 });
    const storedRecords = [
      { by: { ...by, prompt: "fixture-lookup" }, text: "猫猫猫。", units: [
        { ...part(0, 3), reading: "ねこ", children: [
          { ...part(0, 2), children: [part(0, 1), part(1, 2)] }, part(2, 3),
        ] }, { span: [3, 4], reason: "punctuation" },
      ], grammar: [] },
      { by, text: example, units: [
        { ...part(0, 1), reading: "ねこ" }, { span: [1, 2], reason: "punctuation" },
        part(2, 3), { span: [3, 4], reason: "punctuation" },
        { ...part(4, 8), reading: "キャット" }, { span: [8, 9], reason: "punctuation" },
        { span: [9, 11], reason: "no-entry" }, { span: [11, 12], reason: "no-entry" },
        { span: [12, 13], reason: "no-entry" }, { span: [13, 14], reason: "punctuation" },
        { span: [14, 20], reason: "no-entry" }, { span: [20, 21], reason: "punctuation" },
        { span: [21, 22], reason: "no-entry" }, { span: [22, 23], reason: "punctuation" },
        { span: [23, 24], reason: "punctuation" },
      ], grammar: [{ point: "unavailable", spans: [[0, 1]] }] },
      { by, text: "犬。", units: [{ span: [0, 1], entry: "jmdict/2" }, { span: [1, 2], reason: "punctuation" }], grammar: [] },
      { by, text: "猫！", units: [{ span: [0, 1], entry: "jmdict/1", sense: 7 }, { span: [1, 2], reason: "punctuation" }], grammar: [] },
      { by: { ...by, model: "test/model-3" }, text: "鳥。", units: [{ span: [0, 1], reason: "no-entry" }, { span: [1, 2], reason: "punctuation" }], grammar: [] },
    ];
    const input = Buffer.from(storedRecords.map((annotation) => JSON.stringify({ key: hash(annotation.text), annotation })).join("\n"));
    await expect(writeAnnotationPack(url, annotations, ja, corpus,
      Buffer.from(input.toString().replaceAll(by.lexicon, `ja@${"0".repeat(64)}`)))).rejects.toThrow("original ja manifest");
    const analyzerInput: NonNullable<Parameters<typeof writeAnnotationPack>[6]> = {
      dataset: `ja@${words.contentHash}/tatoeba@${sentences.contentHash}`,
      samples: [{
        text: example, corpus: "tatoeba", sourceRef: "3", license, author: null, gold: false, translations: [],
        tokens: [
          { surface: "猫", reading: "ネコ" }, { surface: "、", reading: null },
          { surface: "ん", reading: "ヌ" }, { surface: "、", reading: null },
          { surface: "キャット", reading: "キャット" }, { surface: "、", reading: null },
          { surface: "猫カ", reading: "ネコカ" }, { surface: "1", reading: "イチ" },
          { surface: "A", reading: "エー" }, { surface: "％", reading: "パーセント" },
          { surface: "アウン・サン", reading: "アウン・サン" }, { surface: "・", reading: "・" },
          { surface: "ー", reading: "ー" }, { surface: "゛", reading: "ダクテン" }, { surface: "。", reading: null },
        ].map((token, position) => ({ ...token, position, pos: null, inflection: null })),
      }],
    };
    const extendedJa = join(directory, "extended-ja");
    const changedJa = join(directory, "changed-ja");
    const extendedWords = await buildWords(extendedJa, "added table");
    const changedWords = await buildWords(changedJa, "changed sense");
    await expect(writeAnnotationPack(url, annotations, changedJa, corpus, input, "", analyzerInput, { ja: words }))
      .rejects.toThrow("ja differs in the sense table");
    const { manifest, counts } = await writeAnnotationPack(url, annotations, extendedJa, corpus, input, "", analyzerInput, { ja: words });
    expect(counts).toEqual({ records: 5, annotated: 2, missingSentence: 1, missingEntry: 1, invalidReference: 1, grammarOmitted: 1, readingsOmitted: 1, words: 1 });
    expect(extendedWords.files).toMatchObject(words.files);
    expect(extendedWords.rowCounts.lexeme_frequency).toBe(1);
    expect(manifest.dependencies.map(({ contentHash }) => contentHash)).toEqual([extendedWords.contentHash, sentences.contentHash]);
    expect(manifest.rowCounts).toEqual({ source: 2, producer: 2, sentence_token: 19, sentence_span: 2, sentence_sense: 8 });

    const mixedRecords = storedRecords.map((record, i) =>
      i === 0 ? { ...record, by: { ...record.by, lexicon: `ja@${extendedWords.contentHash}` } } : record);
    const mixedInput = Buffer.from(mixedRecords.map((annotation) => JSON.stringify({ key: hash(annotation.text), annotation })).join("\n"));
    const mixedAnnotations = join(directory, "mixed-annotations");
    const mixed = await writeAnnotationPack(url, mixedAnnotations, extendedJa, corpus, mixedInput, "", analyzerInput, { ja: [words] });
    expect(mixed.counts).toEqual(counts);
    await expect(writeAnnotationPack(url, annotations, changedJa, corpus, mixedInput, "", analyzerInput, { ja: [words, extendedWords] }))
      .rejects.toThrow("ja differs in the sense table");
    expect(changedWords.contentHash).not.toBe(words.contentHash);

    const { id } = await loadDataset(url, [annotations, corpus, extendedJa]);
    dictionary = await Dictionary.open(url, { dataset: id });
    const annotated = await dictionary.sentence("tatoeba", "3");
    expect(annotated?.words).toMatchObject([
      { sourceId: "jmdict", ref: "1", positions: [0, 2, 4], sense: { index: 0, by: "model" } },
    ]);
    expect(annotated?.tokens).toMatchObject([
      { text: "猫", reading: "ねこ" }, { text: "、" }, { text: "ん" }, { text: "、" }, { text: "キャット" }, { text: "、" },
      { text: "猫カ", reading: "ねこか" }, { text: "1", reading: "いち" }, { text: "A", reading: "えー" },
      { text: "％", reading: "ぱーせんと" }, { text: "アウン・サン" }, { text: "・" }, { text: "ー" }, { text: "゛" }, { text: "。" },
    ]);
    expect(annotated?.tokens[2]?.reading).toBeUndefined();
    expect(annotated?.tokens[4]?.reading).toBeUndefined();
    expect(annotated?.tokens[10]?.reading).toBeUndefined();
    expect(annotated?.tokens[11]?.reading).toBeUndefined();
    expect(annotated?.tokens[12]?.reading).toBeUndefined();
    expect(annotated?.tokens[13]?.reading).toBeUndefined();
    expect(annotated?.sources).toEqual(expect.arrayContaining([expect.objectContaining({ producer: expect.objectContaining({ model: by.model }) })]));
    expect((await dictionary.sentence("tatoeba", "2"))?.words).toEqual([]);
    expect((await dictionary.entry("jmdict", "1"))?.senses).toMatchObject([{ usage: { sentences: 2 } }]);
  } finally {
    await dictionary?.close();
    try {
      await admin`DROP DATABASE IF EXISTS ${admin(name)} WITH (FORCE)`;
    } finally {
      await admin.end();
      await rm(directory, { recursive: true, force: true });
    }
  }
}, 60_000);
