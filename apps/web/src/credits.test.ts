import { expect, test } from "vitest";
import { modelTasks, recipeName, runDate, shortRunDate, sourceGroups, type Credit } from "./credits.ts";

const source = (id: string, name: string, more: Partial<Credit> = {}): Credit => ({
  id, name, version: "1", url: "https://example.org", license: "CC0-1.0", licenseUrl: "", attribution: "", kind: "source", ...more,
});
const model = (id: string, task: string, modelName: string, more: Partial<Credit> = {}, methodVersion = "1") =>
  source(id, id, { kind: "model", language: "ja", ...more, producer: { task, modelName, method: "m", methodVersion, given: "g" } });

const ids = (groups: { title: string; items: { id: string }[] }[]) => groups.map(({ title, items }) => [title, items.map(({ id }) => id)]);

test("lists a task once in each language, with the recipe that made the most rows first", () => {
  const groups = modelTasks([
    model("a", "word-senses", "Model A"),
    model("b", "word-senses", "Model B", { rows: [{ table: "sentence_sense", rows: 2 }] }),
    model("t", "translations", "Model A"),
    model("s", "word-senses", "Model A", { language: "es" }),
    model("v", "vectors", "Model C", { language: undefined }),
  ]);
  expect(ids(groups)).toEqual([["Japanese", ["translations", "word-senses"]], ["Spanish", ["word-senses"]], ["Every language", ["vectors"]]]);
  expect(groups[0]!.items[1]).toMatchObject({ name: "Word senses", models: [{ id: "b" }, { id: "a" }] });
});

test("names a recipe by its model, and by its version where the model did the task twice", () => {
  const models = [model("a", "t", "Model A"), model("b", "t", "Model B", {}, "1"), model("c", "t", "Model B", {}, "2")];
  expect(models.map((item) => recipeName(item, models))).toEqual(["Model A", "Model B, 1", "Model B, 2"]);
});

test("gives every recipe of a task a name of its own", () => {
  const recipe = (id: string, version: string, harness: string, more: Partial<Credit> = {}, readerLanguage?: string) => {
    const item = model(id, "t", "Model", more, version);
    return { ...item, producer: { ...item.producer!, harness, readerLanguage } };
  };
  const names = (models: Credit[]) => models.map((item) => recipeName(item, models));
  expect(names([recipe("a", "1", "H1"), recipe("b", "2", "H1"), recipe("c", "2", "H2")])).toEqual(["Model, 1, H1", "Model, 2, H1", "Model, 2, H2"]);
  expect(names([recipe("a", "1", "H", {}, "en"), recipe("b", "1", "H", {}, "es")])).toEqual(["Model, English", "Model, Spanish"]);
  expect(names([recipe("a", "1", "H", { corpus: { id: "x", name: "X" } }), recipe("b", "1", "H", { corpus: { id: "y", name: "Y" } })])).toEqual(["Model, X", "Model, Y"]);
  expect(names([recipe("a", "1", "H"), recipe("b", "1", "H")])).toEqual(["Model, a", "Model, b"]);
});

test("groups sources into corpora, each language's and every language's", () => {
  const groups = sourceGroups([
    source("rule", "Ratings", { kind: "rule" }),
    source("dictionary", "Dictionary", { language: "ja" }),
    model("model", "translations", "Model A"),
    source("corpus", "Corpus", { corpus: { id: "corpus", name: "Corpus" } }),
    source("tags", "Corpus tags", { corpus: { id: "corpus", name: "Corpus" } }),
  ]);
  expect(ids(groups)).toEqual([["Corpora", ["corpus", "tags"]], ["Japanese", ["dictionary"]], ["Every language", ["rule"]]]);
});

test.each([
  ["2026-12-22T21:08:00-06:00", "December 22, 2026"],
  ["2026-12-05/2026-12-17", "December 5, 2026 to December 17, 2026"],
  ["winter 2026", "winter 2026"],
])("reads %s as %s", (ranAt, text) => { expect(runDate(ranAt)).toBe(text); });

test.each([
  ["2026-12-22T21:08:00-06:00", "Dec 22, 2026"],
  ["2026-12-05/2026-12-17", "Dec 17, 2026"],
  ["winter 2026", "winter 2026"],
])("shortens %s to %s", (ranAt, text) => { expect(shortRunDate(ranAt)).toBe(text); });
