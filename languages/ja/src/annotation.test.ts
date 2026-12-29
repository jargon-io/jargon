import { expect, it } from "vitest";
import { checkBatch, hash, readGold, scoreUnsure } from "@jargon/annotate";
import { applyLookupPass, requestedLookups } from "./annotation-records.ts";
import { prepare, type Input, type Sample } from "./annotation.ts";

function sample(text: string): Sample {
  return {
    text, corpus: "sample", sourceRef: text, license: "", author: null, gold: true, translations: [],
    tokens: [{ position: 0, surface: text, reading: null, pos: null, inflection: null }],
  };
}

const input: Input = {
  dataset: "sample", counts: [], sources: [], grammar: [],
  samples: ["fragment", "word"].map(sample),
  lexicon: [
    { entry: "dictionary/1", forms: ["canonical"], readings: ["reading"], senses: [] },
    { entry: "dictionary/2", forms: ["word"], readings: [], senses: [] },
  ],
};

function result(prepared: ReturnType<typeof prepare>, texts: string[], units: unknown[][]) {
  return checkBatch({ annotations: units.map((units, index) => ({ number: index + 1, units, grammar: [] })) },
    texts, prepared, "test/model-1", "local");
}

it("includes usage notes on their own sense rows", () => {
  const lexicon = [{ ...input.lexicon[1]!, senses: [
    { pos: ["particle"], glosses: ["first", "second", "third"], info: ["Usage one.", "Usage two."] },
    { pos: ["noun"], glosses: ["meaning"], info: [] },
    { pos: ["verb"], glosses: ["action"] },
  ] }];
  const prepared = prepare({ ...input, lexicon }, [sample("word")]);
  const glossary = JSON.parse(prepared.prompt(prepared.items).split("\n")[1]!);
  expect(glossary[0][3]).toEqual([
    [["particle"], ["first", "second"], ["Usage one.", "Usage two."]],
    [["noun"], ["meaning"]],
    [["verb"], ["action"]],
  ]);
});

it("adds requested dictionary forms only to the text that requested them", () => {
  const first = prepare(input, input.samples);
  const span = [0, 8];
  expect(first.prompt([first.items[0]!])).not.toContain("dictionary/1");
  const baseline = result(first, ["fragment", "word"], [
    [{ span, reason: "no-entry", lookup: ["canonical", "reading", "missing"] }],
    [{ span: [0, 4], entry: "dictionary/2", unsure: true }],
  ]).records;
  const second = prepare(input, input.samples, new Map([["fragment", requestedLookups(baseline[0]!.annotation)]]));
  expect(second.items.map(({ text }) => text)).toEqual(["fragment"]);
  expect(second.reference.offered?.get("fragment")).toEqual(new Set(["dictionary/1"]));
  expect(second.prompt(second.items)).toContain('"forms":[["canonical",["dictionary/1"]],["reading",["dictionary/1"]],["missing",[]]]');
  expect(result(second, ["fragment"], [[{ span, entry: "dictionary/2" }]]).rejected).toHaveLength(1);
  const retried = result(second, ["fragment"], [[{ span, entry: "dictionary/1" }]]).records;
  const before = new Map(baseline.map((row) => [row.key, row]));
  expect(applyLookupPass(before, new Map()).missing).toEqual([hash("fragment")]);
  const { records, missing } = applyLookupPass(before, new Map(retried.map((row) => [row.key, row])));
  expect(missing).toEqual([]);
  expect(records.get(hash("fragment"))?.annotation.units).toEqual([{ span, entry: "dictionary/1" }]);
  expect(records.get(hash("word"))?.annotation.units).toEqual([{ span: [0, 4], entry: "dictionary/2", unsure: true }]);
  const stale = structuredClone(retried[0]!);
  stale.annotation.by.lookupFrom = "different";
  expect(() => applyLookupPass(before, new Map([[stale.key, stale]]))).toThrow("does not match");
});

it("scores marks only at reviewed link positions, including senses", () => {
  const key = hash("abc");
  const { gold } = readGold([{ key, text: "abc", split: "development", grammarAbsenceKnown: false, partial: true,
    fields: { segmentation: [], entry: [["[0,1]", null], ["[1,2]", "dictionary/2"]], reading: [], grammar: [],
      sense: [["[0,1]", '["dictionary/1", 2]']] } }]);
  const { marked, unmarked } = scoreUnsure(gold, new Map([[key, { units: [
    { span: [0, 1], entry: "dictionary/1", sense: 1, unsure: true },
    { span: [1, 2], entry: "dictionary/2" },
    { span: [2, 3], entry: "dictionary/3", unsure: true },
  ], grammar: [] }]]));
  expect(marked).toEqual({ wrong: 1, judged: 1, unjudged: 1, wrongRate: 1 });
  expect(unmarked).toEqual({ wrong: 0, judged: 1, unjudged: 0, wrongRate: 0 });
});

it("uses the word form as context for links to its parts", () => {
  const compound = { ...sample("word"), wordForm: "dictionary/2" };
  const prepared = prepare(input, [compound]);
  const span = [0, 4];
  expect(result(prepared, ["word"], [[{ span, entry: "dictionary/2" }]]).rejected).toHaveLength(1);
  expect(result(prepared, ["word"], [[{ span, entry: "dictionary/2", children: [
    { span: [0, 2], reason: "no-entry" }, { span: [2, 4], reason: "no-entry" },
  ] }]]).records).toHaveLength(1);
});
