import { expect, test } from "vitest";
import { highlight } from "./highlight.ts";

const colored = (text: string, lang: "json" | "mdc") =>
  Object.fromEntries(highlight(text, lang).flat().map(({ content, color }) => [content, color?.match(/--(?:code-)?(\w+)/)?.[1]]));

test("colors JSON by what each part is", () => {
  expect(colored('{"min": 1, "type": "object", "ok": true}', "json"))
    .toMatchObject({ min: "key", 1: "literal", type: "key", object: "string", true: "literal", "{": "punctuation" });
});

test("colors a prompt's inputs and quoted code, and leaves its prose", () => {
  expect(colored("Pick a sense from `batch.txt`.\nWord: {{written_form.text}}", "mdc"))
    .toMatchObject({ "Pick a sense from ": "foreground", "batch.txt": "string", "Word: ": "foreground", "written_form.text": "input" });
});
