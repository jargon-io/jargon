import { expect, test } from "vitest";
import { hash, packageName, readGold, scoreAgainstGold, validate } from "./index.ts";

test("exports the package name", () => {
  expect(packageName()).toBe("@jargon/annotate");
});

test("scores an expression, its parts or both inside a partial key", () => {
  const text = "abc";
  const key = hash(text);
  const whole = { span: [0, 2], entry: "pair" };
  const parts = [{ span: [0, 1], entry: "first" }, { span: [1, 2], entry: "second" }];
  const units = [whole, ...parts].reverse();
  const { gold } = readGold([{ key, text, split: "development", partial: true, grammarAbsenceKnown: false,
    fields: { segmentation: units.map(({ span }) => [JSON.stringify(span), JSON.stringify(span)]),
      entry: units.map(({ span, entry }) => [JSON.stringify(span), entry]), sense: [], reading: [], grammar: [] } }]);
  const score = (roots: unknown[]) => scoreAgainstGold(gold, [key], new Map([[key,
    validate({ units: [...roots, { span: [2, 3], entry: "outside" }], grammar: [] }, text)]]));
  for (const [index, roots] of [[whole], parts, [{ ...whole, children: parts }]].entries()) {
    const count = { correct: index + 1, total: index + 1 };
    expect(score(roots).accuracy).toMatchObject({ segmentation: count, entry: count, sense: { total: 0 } });
  }
  expect(score([{ ...whole, children: [parts[0], { ...parts[1], entry: "wrong" }] }]).accuracy.entry)
    .toEqual({ correct: 2, total: 3 });
  expect(() => score([{ ...whole, children: [whole] }])).toThrow("children");
  expect(() => score([{ ...whole, children: parts.toReversed() }])).toThrow("tile");
  const crossing = validate({ units: [{ span: [0, 3], entry: "wrong" }], grammar: [] }, text);
  expect(scoreAgainstGold(gold, [key], new Map([[key, crossing]])).accuracy.segmentation.correct).toBe(0);
});
