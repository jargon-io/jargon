import type { Source } from "@jargon/db";
import { expect, test } from "vitest";
import { modelTasks, runDate, shortRunDate, sourceGroups, type Credit } from "./credits.ts";

const source = (id: string, name: string, more: Partial<Credit> = {}): Credit => ({
  id, name, version: "1", url: "https://example.org", license: "CC0-1.0", licenseUrl: "", attribution: "", kind: "source", ...more,
});
const model = (id: string, name: string, modelName: string) =>
  source(id, name, { kind: "model", producer: { modelName, method: "m", methodVersion: "1", given: "g" } as Source["producer"] });

test("lists a task once with every model that did it", () => {
  const tasks = modelTasks([
    model("a", "Model A: word senses", "Model A"),
    model("t", "Translations", "Model A"),
    model("b", "Model B: word senses", "Model B"),
  ]);
  expect(tasks.map(({ name, models }) => [name, models.map(({ id }) => id)])).toEqual([["Translations", ["t"]], ["Word senses", ["a", "b"]]]);
});

test("groups sources by whether they hold sentences and what made them", () => {
  const groups = sourceGroups([
    source("rule", "Ratings", { kind: "rule" }),
    source("dictionary", "Dictionary"),
    model("model", "Translations", "Model A"),
    source("corpus", "Corpus", { sentences: [{ language: "es", count: 2 }] }),
  ]);
  expect(groups.map(({ title, sources }) => [title, sources.map(({ id }) => id)]))
    .toEqual([["Corpora", ["corpus"]], ["Reference data", ["dictionary"]], ["Derived by a rule", ["rule"]]]);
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
