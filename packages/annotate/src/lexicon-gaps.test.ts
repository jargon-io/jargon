import { expect, test } from "vitest";
import { lexiconGaps } from "./lexicon-gaps.ts";
import { type Answer } from "./disagreements.ts";

test("counts only unlinked spans and ranks matching surfaces by occurrence", () => {
  const answer: Answer = {
    text: "a𐐀a𐐀?Z",
    units: [
      { span: [0, 2], entry: "expression", children: [
        { span: [0, 1], reason: "name" },
        { span: [1, 2], reason: "no-entry" },
      ] },
      { span: [2, 3], entry: "a" },
      { span: [3, 4], reason: "no-entry" },
      { span: [4, 5], reason: "punctuation" },
      { span: [5, 6], reason: "no-entry" },
    ],
    grammar: [],
  };
  const lexicon = new Map([
    ["a", ["a"]],
    ["𐐀", ["entry-1", "entry-2", "entry-1"]],
    ["a𐐀", ["expression"]],
    ["Z", ["Z"]],
  ]);
  expect(lexiconGaps(new Map([["key", answer]]), (surface) => lexicon.get(surface) ?? [])).toEqual({
    unlinked: 5,
    matched: 4,
    matches: [
      { surface: "𐐀", count: 2, entries: ["entry-1", "entry-2"], occurrences: [
        { key: "key", span: [1, 2], reason: "no-entry", humanChecked: false },
        { key: "key", span: [3, 4], reason: "no-entry", humanChecked: false },
      ] },
      { surface: "Z", count: 1, entries: ["Z"], occurrences: [
        { key: "key", span: [5, 6], reason: "no-entry", humanChecked: false },
      ] },
      { surface: "a", count: 1, entries: ["a"], occurrences: [
        { key: "key", span: [0, 1], reason: "name", humanChecked: false },
      ] },
    ],
  });
});
