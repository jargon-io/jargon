import { createHighlighterCoreSync, type ThemedToken, type ThemeRegistration } from "@shikijs/core";
import { createJavaScriptRegexEngine } from "@shikijs/engine-javascript";
import json from "@shikijs/langs/json";
import mdc from "@shikijs/langs/mdc";

const color = (name: string, ...scope: string[]) => ({ scope, settings: { foreground: `var(--code-${name})` } });

// Its colours are the palette's, named in `styles.css`, so one theme serves light, dark and high contrast.
const theme: ThemeRegistration = {
  name: "jargon",
  type: "light",
  fg: "var(--foreground)",
  bg: "var(--background)",
  settings: [
    color("punctuation", "punctuation"),
    color("string", "string", "markup.inline.raw"),
    color("key", "support.type.property-name"),
    color("literal", "constant.numeric", "constant.language"),
    color("heading", "markup.heading", "entity.name.section"),
    color("tag", "entity.name.tag"),
    color("input", "variable"),
  ],
};

// A prompt is Markdown with `{{table.column}}` inputs, which is what MDC is.
const highlighter = createHighlighterCoreSync({ themes: [theme], langs: [json, mdc], engine: createJavaScriptRegexEngine() });

/** Each line's tokens with their colours. */
export const highlight = (text: string, lang: "json" | "mdc"): ThemedToken[][] => highlighter.codeToTokensBase(text, { lang, theme: "jargon" });
