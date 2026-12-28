import type { Meta, StoryObj } from "@storybook/html-vite";
import { renderToStaticMarkup } from "react-dom/server";
import type { ExplanationNodes } from "../../api.ts";
import { sentence } from "../../fixtures/dictionary.ts";
import { ExplanationBody } from "./explanation.tsx";

const word = sentence.words[0]!;
const example = `sentence:${sentence.sourceId}/${sentence.ref}`;
const markedWord = `word:${word.sourceId}/${word.ref}`;
const body = `[](${example} mark=${markedWord})\n\nThe first word names the **topic** of the sentence.`;
const nodes: ExplanationNodes = {
  nodes: {
    [example]: { kind: "sentence", sentence },
    [markedWord]: { kind: "word", word: { ...word, language: sentence.language } },
  },
  outlines: { [example]: { tokens: sentence.tokens, words: sentence.words, grammar: sentence.grammar } },
  marks: { [`${example} ${markedWord}`]: word.positions },
};

type ExplanationArgs = { body: string; nodes: ExplanationNodes };

const meta = {
  title: "Jargon/Explanation Body",
  args: { body, nodes },
  render: (args) => renderToStaticMarkup(<ExplanationBody {...args} />),
} satisfies Meta<ExplanationArgs>;

export default meta;
export const ResolvedExample: StoryObj<ExplanationArgs> = {};
export const MissingMark: StoryObj<ExplanationArgs> = {
  args: { nodes: { ...nodes, marks: {} } },
};
