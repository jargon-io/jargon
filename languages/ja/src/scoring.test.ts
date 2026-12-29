import { expect, it } from "vitest";
import type { ScoredFields } from "@jargon/annotate";
import { normalizeReadings } from "./scoring.ts";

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

it("normalizes child readings at sentence offsets", () => {
  const fields: ScoredFields = { units: [{ span: [0, 2], entry: "pair", children: [
    { span: [0, 1], entry: "first", reading: "よし" },
    { span: [1, 2], entry: "second", reading: "か" },
  ] }], grammar: [] };
  const children = normalizeReadings("𠮷か", fields).units[0]!.children!;
  expect(children[0]).toHaveProperty("reading", "よし");
  expect(children[1]).not.toHaveProperty("reading");
});
