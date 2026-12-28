import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { EntrySentence, ExplanationNodes } from "../../api.ts";
import { ExplanationBody } from "./explanation.tsx";

const sentence: EntrySentence = {
  sourceId: "examples",
  ref: "sample",
  language: "en",
  text: "An example",
  license: "CC0-1.0",
  tokens: [{ text: "An ", marked: true }, { text: "example" }],
  translations: [{ sourceId: "examples", ref: "translation", language: "en", text: "A translation", license: "CC0-1.0" }],
};
const example = "sentence:examples/sample";
const point = "grammar:patterns/sample";
const anotherPoint = "grammar:patterns/another";
const nodes: ExplanationNodes = {
  nodes: {
    [example]: { kind: "sentence", sentence },
    [point]: { kind: "grammar", grammar: { slug: "sample-pattern", pattern: "Sample pattern", language: "en" } },
    [anotherPoint]: { kind: "grammar", grammar: { slug: "another-pattern", pattern: "Another pattern", language: "en" } },
  },
  outlines: { [example]: { tokens: sentence.tokens, words: [], grammar: [] } },
  marks: {},
};

const missingMarks: { tag: string; marks: ExplanationNodes["marks"] }[] = [
  { tag: `mark=${point}`, marks: {} },
  { tag: `outline=${point}`, marks: { [`${example} ${point}`]: [] } },
  { tag: `outline=${point},${anotherPoint}`, marks: { [`${example} ${point}`]: [0] } },
];

test.each(missingMarks)("shows an unmarked example when $tag lacks tokens", ({ tag, marks }) => {
  const body = `[](${example} ${tag})\n\nThe rest of the explanation.`;
  const html = renderToStaticMarkup(<ExplanationBody body={body} nodes={{ ...nodes, marks }} />);
  expect(html).toContain('href="/sentence/examples/sample"');
  expect(html).toContain("example</span>");
  expect(html).toContain("A translation");
  expect(html).toContain("The rest of the explanation.");
  expect(html).not.toContain("<mark");
  expect(html).not.toContain('aria-label="Words and grammar"');
});

test.each(["mark", "outline"])("keeps the outline when %s has tokens", (tag) => {
  const body = `[](${example} ${tag}=${point})`;
  const marks = { [`${example} ${point}`]: [0] };
  const html = renderToStaticMarkup(<ExplanationBody body={body} nodes={{ ...nodes, marks }} />);
  expect(html).toContain('data-focused="0"');
  expect(html).toContain('aria-label="Words and grammar"');
});

test("keeps an existing outline for an untagged example", () => {
  const html = renderToStaticMarkup(<ExplanationBody body={`[](${example})`} nodes={nodes} />);
  expect(html).toContain('aria-label="Words and grammar"');
});

test("highlights inline tokens only when the requested mark is available", () => {
  const body = `Read [](${example} mark=${point}) here.`;
  const html = renderToStaticMarkup(<ExplanationBody body={body} nodes={nodes} />);
  const marks = { [`${example} ${point}`]: [0] };
  const marked = renderToStaticMarkup(<ExplanationBody body={body} nodes={{ ...nodes, marks }} />);
  expect(html).toContain('href="/sentence/examples/sample"');
  expect(html).toContain(" here.");
  expect(html).not.toContain("<mark");
  expect(marked).toContain("<mark");
});

test("renders unresolved link labels and bare references without anchors", () => {
  const body = `[](${example}) [](sentence:examples/missing)\n\nRead the [missing example](sentence:examples/missing) and the [related point](grammar:patterns/missing). See [](${point}).`;
  const html = renderToStaticMarkup(<ExplanationBody body={body} nodes={nodes} />);
  expect(html).toContain('href="/sentence/examples/sample"');
  expect(html).toContain("<span>examples/missing</span>");
  expect(html).toContain("<span>missing example</span>");
  expect(html).toContain("<span>related point</span>");
  expect(html).toContain('href="/grammar/sample-pattern"');
  expect(html).not.toContain("/sentence/examples/missing");
  expect(html).not.toContain('href="#"');
});
