import { expect, test } from "vitest";
import { disagreements, type Answer } from "./disagreements.ts";

test("pairs exact code-point spans at every depth and retains discontinuous grammar", () => {
  const text = "a🙂bc";
  const left: Answer = {
    text,
    units: [
      { span: [0, 2], entry: "phrase", children: [
        { span: [0, 1], entry: "a" }, { span: [1, 2], reason: "no-entry" },
      ] },
      { span: [2, 4], entry: "b", sense: 1 },
    ],
    grammar: [
      { point: "shared", spans: [[3, 4], [0, 1]] },
      { point: "different", spans: [[1, 2], [3, 4]] },
    ],
  };
  const right: Answer = {
    text,
    units: [
      { span: [0, 1], entry: "other" }, { span: [1, 2], reason: "name" },
      { span: [2, 4], entry: "b", sense: 2 },
    ],
    grammar: [{ point: "shared", spans: [[0, 1], [3, 4]] }],
  };
  const report = disagreements(new Map([["key", left], ["unpaired-a", left]]),
    new Map([["key", right], ["unpaired-b", right]]));
  expect(report).toEqual({
    paired: 1,
    onlyLeft: ["unpaired-a"], onlyRight: ["unpaired-b"],
    differences: [
      { key: "key", text, humanChecked: false, field: "entry", spans: [[0, 1]], surfaces: ["a"], left: "a", right: "other" },
      { key: "key", text, humanChecked: false, field: "segmentation", spans: [[0, 2]], surfaces: ["a🙂"], left: true, right: false },
      { key: "key", text, humanChecked: false, field: "sense", spans: [[2, 4]], surfaces: ["bc"], left: 1, right: 2 },
      { key: "key", text, humanChecked: false, field: "grammar", point: "different", spans: [[1, 2], [3, 4]], surfaces: ["🙂", "c"], left: true, right: false },
    ],
  });
});

test("a dropped label cannot vote on absence or hide a difference elsewhere", () => {
  const text = "ab";
  const left: Answer = {
    text, units: [{ span: [0, 1], entry: "a", reading: "a" }, { span: [1, 2], entry: "b", reading: "b" }],
    grammar: [{ point: "a", spans: [[0, 1]] }],
    dropped: [{ kind: "reading", span: [0, 1] }],
  };
  const right: Answer = {
    text, units: [{ span: [0, 1], entry: "a", reading: "ah" }, { span: [1, 2], entry: "b" }],
    grammar: [{ point: "b", spans: [[1, 2]] }], dropped: [{ kind: "grammar" }],
  };
  const report = disagreements(new Map([["key", left]]), new Map([["key", right]]));
  expect(report.differences.map(({ field, spans, left, right }) => ({ field, spans, left, right }))).toEqual([
    { field: "reading", spans: [[1, 2]], left: "b", right: null },
    { field: "grammar", spans: [[1, 2]], left: false, right: true },
  ]);
});
