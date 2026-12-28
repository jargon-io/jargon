import type { SentenceDetail } from "@jargon/db";
import type { Meta, StoryObj } from "@storybook/html-vite";
import { renderToStaticMarkup } from "react-dom/server";
import { SentenceImage } from "./media.tsx";
import { SentenceOutline, Translations } from "./sentence.tsx";

const sentence: SentenceDetail = {
  sourceId: "example", ref: "sentence", language: "en", text: "Open the book.", license: "CC0-1.0",
  tokens: [{ text: "Open", entry: { sourceId: "example", ref: "open" } }, { text: " the " }, { text: "book." }],
  translations: [{ sourceId: "example", ref: "translation", language: "fr", text: "Ouvrez le livre.", license: "CC0-1.0" }],
  words: [{
    sourceId: "example", ref: "open", headword: "Open", gloss: "To make accessible", pos: [], rating: 1,
    positions: [0], runs: [{ position: 0, length: 1 }],
  }],
  grammar: [], characters: [], sources: [],
};

const meta = { title: "Jargon/Sentence controls" } satisfies Meta;
export default meta;

export const Outline: StoryObj<typeof meta> = {
  render: () => renderToStaticMarkup(
    <SentenceOutline sentence={sentence}>
      <Translations sentence={sentence} url={new URL("https://example.org/sentence/example/sentence")} />
    </SentenceOutline>,
  ),
};

export const Picture: StoryObj<typeof meta> = {
  render: () => renderToStaticMarkup(
    <div className="max-w-xs">
      <SentenceImage
        picture={{
          sourceId: "example", mediaId: 1, url: "/icon-192.png", page: "https://example.org",
          mime: "image/png", width: 192, height: 192, license: "Apache-2.0",
          licenseUrl: "https://www.apache.org/licenses/LICENSE-2.0",
        }}
        language="en"
        text="The Jargon icon."
      />
    </div>,
  ),
};
