import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createDatasetSchema, ensureVector, insertSource } from "../dataset.ts";
import { wordRating } from "../difficulty.ts";
import { buildSchema, datasetSchema, finishDataset, publishDataset, wordUseRatings } from "../finish.ts";
import { Dictionary, connect, crowdedKinds, lastPage, schemaVersion } from "../index.ts";

const adminUrl = process.env.JARGON_TEST_DATABASE_URL;
if (process.env.CI && !adminUrl) throw new Error("JARGON_TEST_DATABASE_URL is required in CI");

describe.skipIf(!adminUrl)("published dataset queries", () => {
  const name = `queries_${randomUUID().replaceAll("-", "")}`;
  const dataset = "aabbccddeeff0011";
  let url: string;
  let dictionary: Dictionary;

  beforeAll(async () => {
    const admin = connect(adminUrl!);
    try {
      await admin`CREATE DATABASE ${admin(name)}`;
    } finally {
      await admin.end();
    }
    const database = new URL(adminUrl!);
    database.pathname = `/${name}`;
    url = database.href;
    const sql = connect(url);
    try {
      await ensureVector(sql);
      await sql.begin(async (db) => {
        await createDatasetSchema(db, buildSchema);
        for (const id of ["lexicon", "examples", "patterns", "characters", "counts", "records", "compound-fixture"]) {
          await insertSource(db, [id, id, "Fixture", "1", "", "", "", "CC0-1.0", "", ""], { language: null, corpus: null });
        }
        await insertSource(db, ["helper", "Helper", "Fixture", "1", "", "", "", "CC0-1.0", "", ""], { language: null, corpus: null }, {
          kind: "rule", task: "fixture-task", method: "fixture", methodVersion: "1", given: "fixture rows",
        });
        for (const id of ["match-rule", "span-rule", "sense-rule", "compound-rule"]) {
          await insertSource(db, [id, id, "Fixture", "1", "", "", "", "CC0-1.0", "", ""], { language: null, corpus: null }, {
            kind: "rule", task: "fixture-task", method: "fixture", methodVersion: "1", given: "fixture rows",
          });
        }
        await insertSource(db, ["vectors", "Vectors", "Fixture", "1", "", "", "", "CC0-1.0", "", ""], { language: "ja", corpus: "examples" }, {
          kind: "model", task: "fixture-task", model: "test/embedding", modelName: "Fixture embeddings", provider: "Fixture",
          method: "fixture", methodVersion: "1", given: "fixture rows",
          ranAt: "2026-01-01T00:00:00Z", prompt: "Fixture input", parameters: { dimensions: 768 },
          outputSchema: { type: "array" }, harness: "Fixture runner", readerLanguage: "en",
          examples: [
            { messages: [{ role: "user", content: "First" }, { role: "assistant", content: "1" }], capturedAt: "2026-01-01", subject: { kind: "sentence", source: "examples", ref: "a" } },
            { messages: [{ role: "user", content: "Second" }], capturedAt: "2026-01-02" },
          ],
        });
        await db.unsafe(fixture);
        await db.unsafe(compoundFixture);
        await finishDataset(db, {});
        // Give the compound-only example the highest score and the lowest difficulty.
        await db`UPDATE lexeme_sentence SET position = sentence_id, rating = sentence_id, level = CASE sentence_id WHEN 101 THEN 1 ELSE 5 END
          WHERE lexeme_id >= 101`;
        await publishDataset(db, dataset);
        await db`INSERT INTO public.jargon_dataset (id, schema_version, finish_version, seeded_at)
          VALUES ('0000000000000000', 'other', 'fixture', '2099-01-01T00:00:00Z'),
                 ('1111111111111111', ${schemaVersion}, 'fixture', '2000-01-01T00:00:00Z')`;
      });
    } finally {
      await sql.end();
    }
    dictionary = await Dictionary.open(url);
  }, 30_000);

  afterAll(async () => {
    await dictionary?.close();
    const admin = connect(adminUrl!);
    try {
      await admin`DROP DATABASE IF EXISTS ${admin(name)} WITH (FORCE)`;
    } finally {
      await admin.end();
    }
  }, 30_000);

  test("selects the latest compatible dataset and validates explicit choices", async () => {
    expect(dictionary.dataset).toBe(dataset);
    expect(dictionary.semanticIndex).toMatchObject({ model: "test/embedding", dimensions: 768, sourceId: "vectors" });
    const explicit = await Dictionary.open(url, { dataset });
    try {
      expect(explicit.dataset).toBe(dataset);
    } finally {
      await explicit.close();
    }
    await expect(Dictionary.open(url, { dataset: "0000000000000000" })).rejects.toThrow(schemaVersion);
    await expect(Dictionary.open(url, { dataset: "missing" })).rejects.toThrow("No dataset");
  });

  test("reads a word's forms, restricted readings, senses, and linked reference entries", async () => {
    const word = await dictionary.word("lexicon", "one");
    expect(word).toMatchObject({
      headword: "猫", reading: "ねこ",
      forms: [{ text: "猫", characters: ["猫"] }, { text: "ネコ" }],
      readings: [{ text: "ねこ", forms: ["猫"], restricted: true }],
      senses: [{ number: 1, glosses: [{ text: "cat" }], partsOfSpeech: [{ code: "n" }] },
        { number: 2, glosses: [{ text: "feline" }] }],
      leadGlosses: [{ text: "cat" }],
      frequencies: [{ scheme: "zipf", value: 5, sourceId: "helper" }],
      frequency: { value: 5 },
      dictionaryEntries: [{ sourceId: "records", ref: "entry", senses: [{ glosses: [{ text: "a small feline" }] }] }],
    });
    expect(word?.senses?.[0]?.labels).toEqual({ register: ["informal"] });
    expect(word?.senses?.map((sense) => sense.notes)).toEqual([["of a house cat", "orig. meaning"], undefined]);
    expect(word?.sources.map((source) => source.id)).toContain("helper");
    // Sentence 2 has each sense chosen on a different span, so it counts once for both.
    expect(word?.senses?.map((sense) => sense.usage)).toEqual([{ sentences: 1, share: 1 }, { sentences: 1, share: 1 }]);
    expect(word?.tokenized).toBeUndefined();
    expect((await dictionary.word("lexicon", "two"))?.senses?.[0]?.usage).toEqual({ sentences: 1, share: 1 });
    expect(await dictionary.word("lexicon", "missing")).toBeUndefined();
  });

  test("identifies listed levels and the rating floor as separate frequency estimates", async () => {
    const listed = await dictionary.word("lexicon", "pair");
    expect(listed?.frequency).toMatchObject({ value: 3, derived: { from: "level" } });
    const uncounted = await dictionary.name("lexicon", "name");
    expect(uncounted?.frequency).toMatchObject({ value: 1.5, derived: { from: "none" } });
  });

  test("links a form's settled parts and lists each compound once", async () => {
    const part = await dictionary.word("lexicon", "one", { kind: "word" });
    expect(part?.list?.facets.kind.values).toContainEqual({ value: "word", count: 2 });
    expect(part?.list?.items).toMatchObject([
      { kind: "word", relation: "builtFrom", word: { ref: "two" } },
      { kind: "word", relation: "builtFrom", word: { ref: "pair" } },
    ]);
    const compound = await dictionary.word("lexicon", "two");
    expect(compound?.tokenized).toMatchObject([{
      text: "猫達",
      tokens: [{ text: "猫", entry: { sourceId: "lexicon", ref: "one" } }, { text: "達" }],
      words: [{ sourceId: "lexicon", ref: "one", gloss: "cat", pos: ["n"], runs: [{ position: 0, length: 1 }], sense: { index: 0, by: "rule" } }],
    }]);
    expect(compound?.tokenized?.[0]?.words[0]?.notes).toEqual(["of a house cat", "orig. meaning"]);
    expect(compound?.tokenized?.[0]?.tokens[1]?.entry).toBeUndefined();
    expect(compound?.sources.map((source) => source.id)).toEqual(expect.arrayContaining(["span-rule", "sense-rule"]));
  });

  test("rejects invalid form senses, self-links and spans beyond the form", async () => {
    const sql = connect(url, { schema: datasetSchema(dataset) });
    try {
      await expect(sql.begin(async (db) => {
        await db`UPDATE form_sense SET sense_id = 3 WHERE written_form_id = 3 AND position = 0`;
        await finishDataset(db, {});
      })).rejects.toThrow("Form 3 at token 0: sense does not belong to its linked part");
      await expect(sql.begin(async (db) => {
        await db`UPDATE form_part SET part_lexeme_id = 2, state = 'linked', reason = NULL WHERE written_form_id = 3 AND position = 1`;
        await finishDataset(db, {});
      })).rejects.toThrow("Form 3 at token 1: part links to its own word");
      await expect(sql.begin(async (db) => {
        await db`UPDATE form_part SET length = 2 WHERE written_form_id = 3 AND position = 1`;
        await finishDataset(db, {});
      })).rejects.toThrow("Form 3 at token 1: span ends beyond its tokens");
    } finally {
      await sql.end();
    }
  });

  test("lists a word's sentences in pages and hides examples flagged by the dataset", async () => {
    const page = await dictionary.word("lexicon", "one", { kind: "sentence", size: 1, page: 99, order: "easy" });
    expect(page?.list?.page).toEqual({ page: 2, size: 1, total: 2 });
    const first = await dictionary.word("lexicon", "one", { kind: "sentence", size: 1, order: "easy" });
    const item = first?.list?.items[0];
    expect(item?.kind).toBe("sentence");
    if (item?.kind !== "sentence") throw new Error("Expected a sentence");
    expect(item.sentence.tokens[0]).toMatchObject({ text: "猫", marked: true });
    expect(item.sentence.grammar).toEqual([]);
  });

  test("ranks standalone examples before contained links without changing the other orders or facets", async () => {
    const refs = (word: Awaited<ReturnType<Dictionary["word"]>>) =>
      word?.list?.items.flatMap((item) => item.kind === "sentence" ? [item.sentence.ref] : []);
    const first = await dictionary.word("compound-fixture", "neld", { kind: "sentence", size: 2 });
    const second = await dictionary.word("compound-fixture", "neld", { kind: "sentence", size: 2, page: 2 });
    expect(refs(first)).toEqual(["mixed", "standalone"]);
    expect(refs(second)).toEqual(["contained"]);
    expect(first?.list?.page.total).toBe(3);
    expect(refs(await dictionary.word("compound-fixture", "neld"))).toEqual(["mixed", "standalone", "contained"]);

    const easy = await dictionary.word("compound-fixture", "neld", { kind: "sentence", order: "easy" });
    expect(refs(easy)).toEqual(["contained", "mixed", "standalone"]);
    expect(refs(await dictionary.word("compound-fixture", "neld", { kind: "sentence", order: "source" }))).toEqual(["contained", "mixed", "standalone"]);
    expect(first?.list?.facets).toEqual(easy?.list?.facets);
    expect(first?.list?.facets.level.values).toEqual([{ value: 1, count: 1 }, { value: 5, count: 2 }]);
    expect(first?.list?.facets.reading.values).toEqual([{ value: "neld", count: 2 }]);
    expect(refs(await dictionary.word("compound-fixture", "neld", { kind: "sentence", reading: "neld" }))).toEqual(["mixed", "contained"]);

    // A word can itself be a span. It is standalone when no longer linked span contains it.
    expect(refs(await dictionary.word("compound-fixture", "suvneld", { kind: "sentence" }))).toEqual(["mixed", "contained"]);
    // Both uses of this word are inside spans. They still appear in score order.
    expect(refs(await dictionary.word("compound-fixture", "suv", { kind: "sentence" }))).toEqual(["contained", "mixed"]);
  });

  test("looks up a proper name and keeps word and name lookups distinct", async () => {
    expect(await dictionary.name("lexicon", "name")).toMatchObject({ headword: "ネコ", leadGlosses: [{ text: "Neko" }] });
    expect(await dictionary.entry("lexicon", "name")).toMatchObject({ headword: "ネコ" });
    expect(await dictionary.word("lexicon", "name")).toBeUndefined();
    expect(await dictionary.name("lexicon", "one")).toBeUndefined();
    expect((await dictionary.search("ネコ", 1, 16, undefined, { kind: "name" })).results)
      .toMatchObject([{ kind: "word", word: { ref: "name" } }]);
  });

  test("reads a sentence's provenance, chosen translation, links and stored media", async () => {
    const sentence = await dictionary.sentence("examples", "a");
    expect(sentence).toMatchObject({
      text: "猫がいる。", author: "Example author",
      translations: [{ ref: "en-b" }, { ref: "en-a" }],
      tokens: [{ text: "猫", entry: { sourceId: "lexicon", ref: "one" } }, { text: "が" }, { text: "いる" }, { text: "。" }],
      words: [{ ref: "one", glosses: ["cat", "feline"], positions: [0], runs: [{ position: 0, length: 1 }] }],
      grammar: [],
      speech: [{ mime: "audio/ogg", url: "https://example.org/cat.ogg", durationMs: 300 }],
      pictures: [{ mime: "image/png", url: "https://example.org/cat.png", width: 16 }],
    });
    expect(sentence?.words[0]?.notes).toBeUndefined();
    expect(sentence?.words[0]?.sense).toBeUndefined();
    const named = await dictionary.sentence("examples", "named");
    expect(named?.words[0]).toMatchObject({ ref: "name", rating: wordRating(undefined) });
    expect(sentence?.list?.items.some((item) => item.relation === "similar")).toBe(true);
    expect(await dictionary.sentence("examples", "hidden")).toBeUndefined();
  });

  test("reads an annotation at its response token positions and lists the matched sentence", async () => {
    const sentence = await dictionary.sentence("examples", "b");
    expect(sentence?.words).toContainEqual(expect.objectContaining({
      ref: "one", gloss: "feline", positions: [0], sense: { index: 1, by: "rule" },
    }));
    expect(sentence?.words).toContainEqual(expect.objectContaining({ ref: "two", positions: [0, 1], runs: [{ position: 0, length: 2 }] }));
    expect(sentence?.grammar).toMatchObject([{ slug: "copula", positions: [2, 3], summary: "States what something is.", rating: expect.any(Number) }]);
    expect(sentence?.sources.map((source) => source.id)).toEqual(expect.arrayContaining(["match-rule", "span-rule", "sense-rule"]));
    const point = await dictionary.grammarPoint("copula", { kind: "sentence" });
    expect(point?.list?.items).toMatchObject([{ kind: "sentence", sentence: {
      ref: "b", grammar: [{ positions: [2, 3] }],
      tokens: [{ text: "猫" }, { text: "達" }, { text: "で", marked: true }, { text: "す", marked: true }, { text: "。" }],
    } }]);
    const word = await dictionary.word("lexicon", "two", { kind: "sentence" });
    expect(word?.list?.items).toMatchObject([{ kind: "sentence", sentence: { ref: "b",
      tokens: [{ text: "猫", marked: true }, { text: "達", marked: true }, { text: "で" }, { text: "す" }, { text: "。" }],
      words: expect.arrayContaining([expect.objectContaining({ positions: [0, 1], pos: [] })]),
    } }]);
    const sql = connect(url, { schema: datasetSchema(dataset) });
    try {
      expect(await sql.unsafe(`SELECT text FROM (${wordUseRatings}) rated WHERE sentence_id = 2 AND lexeme_id = 2`)).toEqual([{ text: "猫達" }]);
    } finally {
      await sql.end();
    }
  });

  test("lists compounds of a sentence's words once and credits the displayed links", async () => {
    const sentence = await dictionary.sentence("examples", "a", { kind: "word" });
    expect(sentence?.list?.items.filter((item) => item.relation === "builtFromPart")).toMatchObject([
      { kind: "word", word: { ref: "two" } },
      { kind: "word", word: { ref: "pair" } },
    ]);
    expect(sentence?.sources.filter((source) => source.id === "compound-rule")).toHaveLength(1);
    const onlySentences = await dictionary.sentence("examples", "a", { kind: "sentence" });
    const sentenceSourceIds = onlySentences?.sources.map((source) => source.id);
    expect(sentenceSourceIds).toContain("span-rule");
    expect(sentenceSourceIds).not.toContain("compound-rule");

    const withCompound = await dictionary.sentence("examples", "b", { kind: "word" });
    expect(withCompound?.list?.items.filter((item) => item.relation === "builtFromPart")).toMatchObject([
      { kind: "word", word: { ref: "pair" } },
    ]);
  });

  test("uses the list first and places estimated words among listed words", async () => {
    const sql = connect(url, { schema: datasetSchema(dataset) });
    try {
      const rows = await sql<{ lexeme_id: number; rating: number }[]>`SELECT lexeme_id, rating FROM lexeme_rating WHERE lexeme_id IN (2, 5) ORDER BY 1`;
      expect(rows).toEqual([{ lexeme_id: 2, rating: wordRating(4) }, { lexeme_id: 5, rating: wordRating(2) }]);
    } finally {
      await sql.end();
    }
    const listed = await dictionary.word("lexicon", "two");
    expect(listed).toMatchObject({ frequency: { value: 4, rank: 2, total: 2 } });
    expect(listed?.frequency?.derived).toBeUndefined();
    const estimated = await dictionary.word("lexicon", "phrase");
    expect(estimated).toMatchObject({
      frequencies: [{ scheme: "zipf", value: 2, sourceId: "vectors" }],
      frequency: { value: 2, rank: 2, total: 2, derived: { from: "estimate" } },
    });
    expect(estimated?.levels).toMatchObject([{ scheme: "jlpt", level: "N1" }]);
    expect((await dictionary.stats("ja")).kanji("語")?.derived).toEqual({
      from: "words", words: [{ text: "猫語", zipf: 3 }], total: 1,
    });
  });

  test("reads character data, the first containing form, and reading facets", async () => {
    const character = await dictionary.character("猫", { kind: "word", reading: "ねこ" });
    expect(character).toMatchObject({
      codepoint: 29483,
      meanings: [{ text: "cat", sourceId: "characters" }],
      readings: [{ text: "ねこ", type: "kun", words: 3 }],
      facts: [{ scheme: "strokes", value: "11" }, { scheme: "fixture-level", value: "A" }],
      list: { filter: { kind: "word", reading: "ねこ" }, page: { total: 2 } },
    });
    expect(character?.list?.items.map((item) => item.kind === "word" && item.word.ref)).toEqual(["one", "two"]);
    const unfiltered = await dictionary.character("猫", { kind: "word" });
    expect(unfiltered?.list?.items.find((item) => item.kind === "word" && item.word.ref === "pair")).toMatchObject({
      word: { form: "猫組" },
    });
    const searchNames = await dictionary.search("猫", 1, 16, undefined, { kind: "name", reading: "ねこ" });
    expect(searchNames.results).toEqual([]);
    expect(await dictionary.character("猫猫")).toBeUndefined();
    expect(character?.strokes).toMatchObject({
      group: { element: "猫", parts: [{ element: "苗", strokes: ["M 1 1 L 2 2"] }] },
      paths: ["M 1 1 L 2 2", "M 2 2 L 3 3"],
      parts: [{ text: "苗", meaning: "seedling" }],
    });
    expect(character?.variants).toMatchObject([{ text: "貓", kinds: [{ type: "fixture-variant" }] }]);
    expect(await dictionary.partAudit()).toMatchObject([{ text: "猫" }]);
    expect((await dictionary.partIndex()).get("苗")?.characters).toMatchObject([{ text: "猫" }]);
  });

  test("lists grammar by language and reads source points, explanations, and examples", async () => {
    const index = await dictionary.grammar("ja");
    expect(index.points).toEqual(expect.arrayContaining([expect.objectContaining({ slug: "exist", pattern: "～がいる", sentences: 1 })]));
    expect((await dictionary.grammar("en")).points).toEqual([]);
    const point = await dictionary.grammarPoint("exist");
    expect(point).toMatchObject({
      title: "Existence", summary: "Indicates presence.",
      members: [{ ref: "chapter", levels: [{ level: "N5" }] }],
      explanations: [{ ref: "explain", text: "Indicates presence in a place." }, { ref: "markup" }],
      words: [{ ref: "one" }],
    });
    const markup = point?.explanations.find((explanation) => explanation.format === "jargon");
    expect(markup?.nodes?.nodes["word:lexicon/one"]).toMatchObject({ kind: "word", word: { ref: "one" } });
    expect(markup?.nodes?.marks["sentence:examples/a word:lexicon/one"]).toEqual([0]);
    expect(markup?.nodes?.outlines?.["sentence:examples/a"]?.grammar).toEqual([]);
    expect(point?.list?.items.filter((item) => item.relation === "grammarUse")).toEqual([]);
    expect(point?.list?.items.find((item) => item.kind === "sentence")).toMatchObject({
      sentence: { ref: "a", grammar: [], tokens: [{ text: "猫" }, { text: "が" }, { text: "いる" }, { text: "。" }] },
    });
    expect(await dictionary.grammarPoint("missing")).toBeUndefined();
  });

  test("keeps a model's scope, recipe and examples, and leaves the examples out of lists", async () => {
    expect(dictionary.source("vectors")).toMatchObject({
      language: "ja", corpus: { id: "examples", name: "examples" },
      producer: { task: "fixture-task", readerLanguage: "en", provider: "Fixture", harness: "Fixture runner" },
    });
    expect(await dictionary.examples("vectors")).toEqual([
      { messages: [{ role: "user", content: "First" }, { role: "assistant", content: "1" }], capturedAt: "2026-01-01", subject: { kind: "sentence", source: "examples", ref: "a" } },
      { messages: [{ role: "user", content: "Second" }], capturedAt: "2026-01-02" },
    ]);
    expect(await dictionary.examples("lexicon")).toEqual([]);
    expect(JSON.stringify(dictionary.sources())).not.toContain("Second");
  });

  test("lists sources and model input metadata with per-table counts", async () => {
    expect(dictionary.source("lexicon")).toMatchObject({ id: "lexicon", license: "CC0-1.0" });
    expect(dictionary.source("missing")).toBeUndefined();
    const { sources } = await dictionary.sourceList();
    expect(sources.find((source) => source.id === "lexicon")?.rows)
      .toContainEqual({ table: "lexeme", rows: 5 });
    expect(sources.find((source) => source.id === "lexicon")?.sentences).toBeUndefined();
    const languages = sources.find((source) => source.id === "examples")?.sentences;
    expect(languages?.map((item) => item.language).sort()).toEqual(["en", "ja"]);
    expect(languages?.reduce((sum, item) => sum + item.count, 0))
      .toBe(sources.find((source) => source.id === "examples")?.rows.find((row) => row.table === "sentence")?.rows);
    expect(await dictionary.modelList()).toMatchObject({
      models: [{ id: "vectors", producer: {
        model: "test/embedding", given: "fixture rows", ranAt: "2026-01-01T00:00:00Z", prompt: "Fixture input",
        parameters: { dimensions: 768 }, outputSchema: { type: "array" },
      } }],
    });
  });

  test("ranks exact glosses before phrase matches and preserves rank across pages", async () => {
    const words = await dictionary.search("cat", 1, 1, undefined, { kind: "word" });
    expect(words).toMatchObject({
      page: { page: 1, size: 1, total: 2 },
      results: [{ kind: "word", word: { ref: "one" }, match: { text: { route: "gloss", how: "exact" } } }],
    });
    const second = await dictionary.search("cat", 99, 1, undefined, { kind: "word" });
    expect(second.page.page).toBe(lastPage(words.page));
    expect(crowdedKinds).toEqual(["name"]);
    expect(second.results).toMatchObject([{ word: { ref: "two" }, match: { text: { how: "contains" } } }]);
    expect((await dictionary.search("\\0   ")).results).toEqual([]);
  });

  test("finds a reading in romaji, a character, a grammar pattern, and sentence translations", async () => {
    expect((await dictionary.search("neko", 1, 16, undefined, { kind: "word" })).results[0])
      .toMatchObject({ word: { ref: "one" }, match: { text: { route: "romaji", how: "exact" } } });
    expect((await dictionary.search("猫")).results[0]).toMatchObject({ kind: "character", character: { text: "猫" } });
    expect((await dictionary.search("がいる", 1, 16, undefined, { kind: "grammar" })).results[0])
      .toMatchObject({ grammar: { slug: "exist" }, match: { text: { route: "pattern", how: "exact" } } });
    const sentences = await dictionary.search("There is a cat", 1, 16, undefined, { kind: "sentence" });
    expect(sentences.results).toMatchObject([{ sentence: { ref: "a" }, match: { text: { route: "translation", how: "exact" } } }]);
    expect((await dictionary.search("secret text")).results).toEqual([]);
    const partial = (await dictionary.search("nekoga", 1, 16, undefined, { kind: "sentence" })).results[0];
    expect(partial).toMatchObject({ sentence: { ref: "a", tokens: [{ marked: true }, { marked: true }, { text: "いる" }, { text: "。" }] } });
  });

  test("deduplicates semantic hits and returns the best sense and visible examples", async () => {
    const vector = new Int8Array(768).fill(32);
    const related = await dictionary.related("animal", vector, 1);
    expect(related).toMatchObject({ available: true, hits: [{ ref: "one", sense: "cat" }], grammar: [{ slug: "exist" }] });
    expect(related.sentences.map((sentence) => sentence.ref).sort()).toEqual(["a", "b"]);
    const search = await dictionary.search("animal", 1, 16, vector);
    expect(search.results.map((result) => result.kind)).toEqual(expect.arrayContaining(["word", "grammar", "sentence"]));
    expect(search.sources.map((source) => source.id)).toContain("vectors");
    expect((await dictionary.search("animal", 1, 16, vector, { kind: "name" })).results)
      .toMatchObject([{ word: { ref: "name" } }]);
    expect((await dictionary.search("cat", 1, 16, new Int8Array(768))).results)
      .toEqual((await dictionary.search("cat")).results);
    expect(search.results.flatMap((result) => result.kind === "sentence" ? [result.sentence.ref] : []).sort()).toEqual(["a", "b"]);
    expect((await dictionary.related("animal", vector, 0)).hits).toEqual([]);
    await expect(dictionary.related("animal", new Int8Array(768))).rejects.toThrow("nonzero embedding");
  });

  test("lists frequent words and the first level of the requested character scheme", async () => {
    expect(await dictionary.home("ja", "fixture-level", 2, { spotlight: "猫" })).toMatchObject({
      words: [{ ref: "one" }, { ref: "two" }],
      characters: [{ text: "猫", meaning: "cat" }],
      spotlight: { text: "猫" },
    });
    expect((await dictionary.stats("ja")).wordCount).toBe(2);
  });
});

const fixture = `
  INSERT INTO lexeme (id, source_id, source_ref, language, kind) VALUES
    (1, 'lexicon', 'one', 'ja', 'word'), (2, 'lexicon', 'two', 'ja', 'word'), (3, 'lexicon', 'name', 'ja', 'name'),
    (4, 'lexicon', 'pair', 'ja', 'word'), (5, 'lexicon', 'phrase', 'ja', 'word');
  INSERT INTO written_form (id, source_id, lexeme_id, position, text, script) VALUES
    (1, 'lexicon', 1, 0, '猫', 'Jpan'), (2, 'lexicon', 1, 1, 'ネコ', 'Kana'),
    (3, 'lexicon', 2, 0, '猫達', 'Jpan'), (4, 'lexicon', 3, 0, 'ネコ', 'Kana'),
    (5, 'lexicon', 3, 1, '猫子', 'Jpan'), (6, 'lexicon', 4, 0, '猫組', 'Jpan'), (7, 'lexicon', 4, 1, '猫達', 'Jpan'),
    (8, 'lexicon', 5, 0, '猫語', 'Jpan');
  INSERT INTO reading (id, source_id, lexeme_id, position, language, system, text) VALUES
    (1, 'lexicon', 1, 0, 'ja', 'kana', 'ねこ'), (2, 'lexicon', 2, 0, 'ja', 'kana', 'ねこたち'),
    (3, 'lexicon', 3, 0, 'ja', 'kana', 'ねこ'), (4, 'lexicon', 4, 0, 'ja', 'kana', 'ねこたち');
  INSERT INTO reading_form (source_id, lexeme_id, reading_id, written_form_id) VALUES
    ('lexicon', 1, 1, 1), ('lexicon', 2, 2, 3), ('lexicon', 3, 3, 4), ('lexicon', 3, 3, 5), ('lexicon', 4, 4, 7);
  INSERT INTO sense (id, source_id, lexeme_id, position, source_data) VALUES
    (1, 'lexicon', 1, 0, '{"info":["of a house cat","orig. meaning"]}'), (2, 'lexicon', 1, 1, NULL),
    (3, 'lexicon', 2, 0, '{"related":[["猫"]]}'), (4, 'lexicon', 3, 0, NULL);
  INSERT INTO gloss (source_id, sense_id, position, language, text) VALUES
    ('lexicon', 1, 0, 'en', 'cat'), ('lexicon', 2, 0, 'en', 'feline'),
    ('lexicon', 3, 0, 'en', 'a group of cat companions'), ('lexicon', 4, 0, 'en', 'Neko');
  INSERT INTO tag VALUES ('lexicon', 'n', 'noun'), ('lexicon', 'casual', 'casual'), ('characters', 'kun', 'kun reading');
  INSERT INTO tag_usage (source_id, tag_source_id, tag, register) VALUES ('helper', 'lexicon', 'casual', 'informal');
  INSERT INTO sense_tag (source_id, sense_id, kind, tag) VALUES ('lexicon', 1, 'usage', 'casual');
  INSERT INTO sense_tag (source_id, sense_id, kind, tag) VALUES ('lexicon', 1, 'pos', 'n');

  INSERT INTO form_token (source_id, written_form_id, position, surface, reading) VALUES
    ('helper', 3, 0, '猫', 'ねこ'), ('helper', 3, 1, '達', 'たち'),
    ('helper', 6, 0, '猫', 'ねこ'), ('helper', 6, 1, '組', 'ぐみ'),
    ('helper', 7, 0, '猫', 'ねこ'), ('helper', 7, 1, '達', 'たち');
  INSERT INTO form_part (source_id, written_form_id, position, length, part_lexeme_id, state, reason) VALUES
    ('span-rule', 3, 0, 1, 1, 'linked', NULL), ('span-rule', 3, 1, 1, NULL, 'ambiguous', 'The suffix has multiple entries'),
    ('compound-rule', 6, 0, 1, 1, 'linked', NULL), ('compound-rule', 7, 0, 1, 1, 'linked', NULL);
  INSERT INTO form_sense VALUES ('sense-rule', 3, 0, 1, 1);

  INSERT INTO character VALUES (29483, 'characters', '猫'), (33495, 'characters', '苗'), (35486, 'characters', '語'), (35987, 'characters', '貓');
  INSERT INTO character_variant_type VALUES ('characters', 'fixture-variant', 'fixture-variant', NULL, 'Variant');
  INSERT INTO character_variant VALUES ('characters', 29483, 35987, 'fixture-variant');
  INSERT INTO character_stroke_group (source_id, codepoint, language, number, parent, element) VALUES
    ('characters', 29483, 'ja', 0, NULL, '猫'), ('characters', 29483, 'ja', 1, 0, '苗');
  INSERT INTO character_stroke VALUES
    ('characters', 29483, 'ja', 2, 0, 'M 2 2 L 3 3'),
    ('characters', 29483, 'ja', 1, 1, 'M 1 1 L 2 2');
  INSERT INTO written_form_character (source_id, written_form_id, codepoint, position) VALUES
    ('lexicon', 1, 29483, 0), ('lexicon', 3, 29483, 0), ('lexicon', 5, 29483, 0),
    ('lexicon', 6, 29483, 0), ('lexicon', 7, 29483, 0), ('lexicon', 8, 35486, 1);
  INSERT INTO character_reading VALUES ('characters', 29483, 'ja', 'kun', 0, 'kana', 'ねこ');
  INSERT INTO character_meaning VALUES ('characters', 29483, 'ja', 0, 'en', 'cat'),
    ('characters', 33495, 'ja', 0, 'en', 'seedling');
  INSERT INTO character_level VALUES ('characters', 29483, 'ja', 'fixture-level', 'A', 1);
  INSERT INTO character_stroke_count VALUES ('characters', 29483, 'ja', 11);
  INSERT INTO lexeme_level VALUES ('helper', 4, 'jlpt', 'N1', 5), ('helper', 5, 'jlpt', 'N1', 5);
  INSERT INTO lexeme_frequency VALUES ('helper', 1, 'zipf', 5, 1), ('helper', 2, 'zipf', 4, 3);
  INSERT INTO lexeme_frequency VALUES ('vectors', 2, 'zipf', 6, NULL), ('vectors', 5, 'zipf', 2, NULL);
  INSERT INTO written_form_frequency (source_id, written_form_id, scheme, key, value) VALUES
    ('counts', 1, 'zipf', '猫', 6), ('helper', 1, 'zipf', '猫', 5),
    ('counts', 3, 'zipf', '猫達', 4), ('helper', 3, 'zipf', '猫達', 4);

  INSERT INTO sentence (id, source_id, source_ref, language, text, author, license) VALUES
    (1, 'examples', 'a', 'ja', '猫がいる。', 'Example author', 'CC0-1.0'),
    (2, 'examples', 'b', 'ja', '猫達です。', NULL, 'CC0-1.0'),
    (3, 'examples', 'hidden', 'ja', '猫は秘密。', NULL, 'CC0-1.0'),
    (4, 'examples', 'en-a', 'en', 'There is a cat.', NULL, 'CC0-1.0'),
    (5, 'examples', 'en-b', 'en', 'A cat is here.', NULL, 'CC0-1.0'),
    (6, 'examples', 'en-c', 'en', 'They are cats.', NULL, 'CC0-1.0'),
    (7, 'examples', 'en-hidden', 'en', 'Secret text.', NULL, 'CC0-1.0'),
    (8, 'examples', 'named', 'ja', 'ネコ。', NULL, 'CC0-1.0');
  INSERT INTO translation VALUES
    ('examples', 1, 4), ('examples', 1, 5), ('examples', 2, 6), ('examples', 3, 7);
  INSERT INTO translation_choice VALUES ('helper', 1, 5);
  INSERT INTO sentence_hidden VALUES (3, 'helper', 'other');
  INSERT INTO sentence_token (source_id, sentence_id, position, surface, reading, lexeme_id) VALUES
    ('helper', 1, 3, '猫', 'ネコ', 1), ('helper', 1, 5, 'が', 'ガ', NULL),
    ('helper', 1, 7, 'いる', 'イル', NULL), ('helper', 1, 9, '。', NULL, NULL),
    ('helper', 2, 2, '猫', 'ネコ', 1), ('helper', 2, 4, '達', 'タチ', NULL), ('helper', 2, 8, 'で', 'デ', NULL),
    ('helper', 2, 10, 'す', 'ス', NULL), ('helper', 2, 12, '。', NULL, NULL), ('helper', 3, 0, '猫', 'ネコ', 1), ('helper', 3, 1, 'は', 'ハ', NULL),
    ('helper', 8, 0, 'ネコ', 'ネコ', 3), ('helper', 8, 1, '。', NULL, NULL);
  INSERT INTO media (id, source_id, source_ref, kind, url, file_url, mime, width, duration_ms, license, license_url) VALUES
    (1, 'examples', 'sound', 'audio', 'https://example.org/sound', 'https://example.org/cat.ogg', 'audio/ogg', NULL, 300, 'CC0-1.0', ''),
    (2, 'examples', 'picture', 'image', 'https://example.org/picture', 'https://example.org/cat.png', 'image/png', 16, NULL, 'CC0-1.0', '');
  INSERT INTO sentence_media (sentence_id, media_id, source_id, role) VALUES
    (1, 1, 'helper', 'speech'), (1, 2, 'helper', 'caption');

  INSERT INTO grammar_point (id, source_id, slug, language, pattern, position)
    VALUES (1, 'patterns', 'exist', 'ja', '～がいる', 0), (2, 'patterns', 'copula', 'ja', 'です', 1);
  INSERT INTO grammar_point_source VALUES ('patterns', 'chapter', 1, 'がいる', 0, NULL);
  INSERT INTO grammar_point_source VALUES ('patterns', 'copula', 2, 'です', 1, NULL);
  INSERT INTO grammar_point_level VALUES ('patterns', 'chapter', 1, 'jlpt', 'N5', 1), ('patterns', 'copula', 2, 'jlpt', 'N5', 1);
  INSERT INTO grammar_point_source_sentence VALUES ('patterns', 'chapter', 1, NULL, 0);
  INSERT INTO grammar_point_sentence VALUES ('patterns', 1, 1, 0), ('patterns', 1, 3, 1);
  INSERT INTO grammar_point_word VALUES ('patterns', 1, 1, 0);
  INSERT INTO grammar_point_character VALUES ('patterns', 1, 29483, 0);
  INSERT INTO grammar_point_summary VALUES ('helper', 1, 'en', 'Existence', 'Indicates presence.'),
    ('helper', 2, 'en', 'Copula', 'States what something is.');
  INSERT INTO grammar_point_match VALUES ('match-rule', 2, 2, 8, 2);
  INSERT INTO sentence_span VALUES ('span-rule', 2, 2, 2, 2), ('span-rule', 3, 0, 2, 5);
  INSERT INTO sentence_sense VALUES ('sense-rule', 2, 2, 1, 2), ('sense-rule', 2, 2, 2, 1);
  INSERT INTO grammar_explanation (source_id, grammar_point_id, source_ref, heading, language, text) VALUES
    ('helper', 1, 'explain', 'Presence', 'en', 'Indicates presence in a place.');
  INSERT INTO grammar_explanation (source_id, grammar_point_id, source_ref, heading, language, text, format) VALUES
    ('helper', 1, 'markup', 'Example', 'en', '[](sentence:examples/a mark=word:lexicon/one)', 'jargon');

  INSERT INTO entry (id, source_id, source_ref, language, headword, pos) VALUES (1, 'records', 'entry', 'ja', '猫', 'noun');
  INSERT INTO entry_sense (id, source_id, entry_id, position) VALUES (1, 'records', 1, 0);
  INSERT INTO entry_gloss VALUES ('records', 1, 0, 'en', 'a small feline');
  INSERT INTO lexeme_entry VALUES ('records', 1, 1);

  INSERT INTO semantic_index (id, source_id, model, dimensions, query_prefix, document_prefix, distribution,
    senses, indexed, sentences, sentences_indexed, grammar_points, grammar_points_indexed)
    VALUES (1, 'vectors', 'test/embedding', 768, '', '', '', 3, 3, 4, 4, 1, 1);
  INSERT INTO sense_vector VALUES
    (1, 'vectors', array_fill(0.25::real, ARRAY[768])::halfvec),
    (2, 'vectors', array_prepend(0.15::real, array_fill(0.25::real, ARRAY[767]))::halfvec),
    (4, 'vectors', array_prepend(0.10::real, array_fill(0.25::real, ARRAY[767]))::halfvec);
  INSERT INTO sentence_vector SELECT id, 'vectors', array_fill(0.25::real, ARRAY[768])::halfvec FROM sentence WHERE id <= 4;
  INSERT INTO grammar_point_vector VALUES (1, 'vectors', array_fill(0.25::real, ARRAY[768])::halfvec);
`;

const compoundFixture = `
  INSERT INTO lexeme (id, source_id, source_ref, language) VALUES
    (101, 'compound-fixture', 'neld', 'en'), (102, 'compound-fixture', 'suv', 'en'),
    (103, 'compound-fixture', 'suvneld', 'en'), (104, 'compound-fixture', 'osuvneld', 'en');
  INSERT INTO written_form (id, source_id, lexeme_id, position, text, script) VALUES
    (101, 'compound-fixture', 101, 0, 'neld', 'Latn'), (102, 'compound-fixture', 102, 0, 'suv', 'Latn'),
    (103, 'compound-fixture', 103, 0, 'suvneld', 'Latn'), (104, 'compound-fixture', 104, 0, 'osuvneld', 'Latn');
  INSERT INTO reading VALUES (101, 'compound-fixture', 101, 0, 'en', 'ipa', 'neld');
  INSERT INTO sentence (id, source_id, source_ref, language, text, license) VALUES
    (101, 'compound-fixture', 'contained', 'en', 'Osuvneld goes here', 'CC0-1.0'),
    (102, 'compound-fixture', 'mixed', 'en', 'Suvneld and neld', 'CC0-1.0'),
    (103, 'compound-fixture', 'standalone', 'en', 'Neld', 'CC0-1.0');
  INSERT INTO sentence_token (source_id, sentence_id, position, surface, reading, lexeme_id) VALUES
    ('helper', 101, 0, 'O', NULL, NULL), ('helper', 101, 2, 'suv', NULL, 102),
    ('helper', 101, 6, 'neld', 'neld', 101), ('helper', 101, 11, 'goes', NULL, NULL),
    ('helper', 101, 16, 'here', NULL, NULL),
    ('helper', 102, 0, 'Suv', NULL, 102), ('helper', 102, 3, 'neld', 'neld', 101),
    ('helper', 102, 8, 'and', NULL, NULL), ('helper', 102, 12, 'neld', NULL, 101),
    ('helper', 103, 0, 'Neld', NULL, 101);
  INSERT INTO sentence_span VALUES
    ('span-rule', 101, 0, 3, 104), ('span-rule', 101, 2, 2, 103), ('span-rule', 102, 0, 2, 103);
`;
