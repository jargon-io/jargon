import { expect, test } from "vitest";
import { candidates, indexLexicon, type Sample } from "./annotation.ts";
import { packageName } from "./index.ts";

test("exports the package name", () => {
  expect(packageName()).toBe("@jargon/ja");
});

test("looks up token spans, lemmas and single kanji", () => {
  const sample: Sample = {
    text: "あさ日を待っ", corpus: "examples", sourceRef: "1", author: null, license: "CC0-1.0",
    gold: false, translations: [], tokens: [
      { position: 0, surface: "あさ日", reading: "あさひ", pos: null, inflection: null },
      { position: 1, surface: "を", reading: null, pos: null, inflection: null },
      { position: 2, surface: "待っ", reading: "まっ", lemma: "待つ", lemmaReading: "マツ", pos: null, inflection: null },
    ],
  };
  const index = indexLexicon([
    { entry: "dict/1", forms: ["あ"], readings: [], senses: [] },
    { entry: "dict/2", forms: ["日"], readings: [], senses: [] },
    { entry: "dict/3", forms: ["さ日"], readings: [], senses: [] },
    { entry: "dict/4", forms: ["を"], readings: [], senses: [] },
    { entry: "dict/5", forms: ["を待つ"], readings: [], senses: [] },
    { entry: "dict/6", forms: ["朝日"], readings: ["あさひ"], senses: [] },
    { entry: "dict/7", forms: [], readings: ["まつ"], senses: [] },
  ]);
  expect(candidates(sample, index).map(({ entry }) => entry)).toEqual(["dict/2", "dict/4", "dict/5", "dict/6", "dict/7"]);
});
