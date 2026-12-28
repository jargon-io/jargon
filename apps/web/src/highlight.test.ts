import { expect, test } from "vitest";
import { highlight } from "./highlight.ts";

const kinds = (text: string, language: "json" | "prompt") => highlight(text, language).filter(({ kind }) => kind).map(({ kind, text: run }) => [kind, run]);

test("tells a JSON key from a string, a number and a literal", () => {
  expect(kinds('{"type": "a \\"b\\"", "min": -1.5, "ok": true}', "json").filter(([kind]) => kind !== "punctuation"))
    .toEqual([["key", '"type"'], ["string", '"a \\"b\\""'], ["key", '"min"'], ["literal", "-1.5"], ["key", '"ok"'], ["literal", "true"]]);
});

test("marks a prompt's speakers, inputs and quoted code, and leaves its prose", () => {
  expect(kinds("System:\nPick 1 of 2 senses in `batch.txt`.\n\nUser:\nWord: {{written_form.text}} <ref>", "prompt"))
    .toEqual([["heading", "System:"], ["string", "`batch.txt`"], ["heading", "User:"], ["input", "{{written_form.text}}"], ["tag", "<ref>"]]);
  expect(kinds("User: the reader's word isn't a heading", "prompt")).toEqual([]);
  expect(kinds('a 5" pipe, the reader\'s "word" here', "prompt")).toEqual([["string", '"word"']]);
});

test.each(["json", "prompt"] as const)("keeps every character of the text as %s", (language) => {
  const text = 'System:\n{"a": [1, null]} an "open quote\n{{x}} `y` <z> {{ broken }\n';
  expect(highlight(text, language).map((run) => run.text).join("")).toBe(text);
});
