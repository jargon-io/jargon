import { expect, it } from "vitest";
import type { ScoredFields } from "@jargon/annotate";
import { addParticlePoints, normalizeReadings } from "./scoring.ts";

it("drops readings and reading repairs on kana spans using code point offsets", () => {
  const fields: ScoredFields = {
    units: [
      { span: [0, 1], entry: "entry/one", reading: "よし" },
      { span: [1, 3], entry: "entry/two", reading: "かな" },
      { span: [3, 5], entry: "entry/three" },
    ],
    grammar: [],
    dropped: [{ kind: "reading", span: [3, 5] }],
  };
  expect(normalizeReadings("𠮷かなｶﾞ", fields)).toEqual({
    units: [
      { span: [0, 1], entry: "entry/one", reading: "よし" },
      { span: [1, 3], entry: "entry/two" },
      { span: [3, 5], entry: "entry/three" },
    ],
    grammar: [],
    dropped: [],
  });
  expect(fields.units[1]).toHaveProperty("reading", "かな");
});

it("adds a particle point only for a mapped sense and keeps existing occurrences", () => {
  const fields: ScoredFields = {
    units: [
      { span: [0, 1], entry: "entry/one", sense: 1 },
      { span: [1, 2], entry: "entry/one", sense: 2 },
      { span: [2, 3], entry: "entry/one", sense: 1 },
      { span: [3, 4], entry: "entry/one" },
    ],
    grammar: [{ point: "point", spans: [[0, 1]] }, { point: "another", spans: [[2, 3]] }],
  };
  expect(addParticlePoints(fields, { "entry/one": { "1": "point" } }).grammar).toEqual([
    ...fields.grammar, { point: "point", spans: [[2, 3]] },
  ]);
});
