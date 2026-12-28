import { expect, test } from "vitest";
import { insertSource, type Db, type Producer, type SourceScope } from "./dataset.ts";

const refuse = { unsafe: () => { throw new Error("wrote a row"); } } as unknown as Db;
const rule: Producer = { kind: "rule", task: "word-links", method: "m", methodVersion: "1", given: "g" };
const insert = (scope: SourceScope, producer?: Producer) => insertSource(refuse, ["id"], scope, producer);

test.each([
  ["no scope", undefined as unknown as SourceScope, undefined, /state its language and corpus/],
  ["no corpus", { language: "ja" } as SourceScope, undefined, /state its language and corpus/],
  ["a language's name for its tag", { language: "Japanese!", corpus: null }, undefined, /isn't a BCP 47 tag/],
  ["a tag that isn't canonical", { language: "JA", corpus: null }, undefined, /isn't a BCP 47 tag/],
  ["a task in words", { language: "ja", corpus: null }, { ...rule, task: "Word links" }, /isn't a task ID/],
  ["a model that names nothing that ran it", { language: "ja", corpus: null }, { ...rule, kind: "model" as const, model: "m", modelName: "M" }, /what ran it/],
])("refuses a source with %s", async (_, scope, producer, error) => {
  await expect(insert(scope, producer)).rejects.toThrow(error);
});

test("writes a source that states its scope", async () => {
  await expect(insert({ language: "ja", corpus: null }, rule)).rejects.toThrow("wrote a row");
});
