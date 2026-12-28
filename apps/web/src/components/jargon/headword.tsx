// A word's spelling as every row and tile sets it: part by part in the colours its page sets it in, when the analyzer
// splits it into the words it's made of, or whole in its part of speech's colour.
import type { HeadwordParts } from "../../api.ts";
import { cn } from "../../lib/utils.ts";
import { Furigana, alignFurigana, furiganaLeading, furiganaSizes, rubySizes, sentenceRuns } from "./furigana.tsx";
import { bandClasses, bandOf, markClasses, roleClasses, standingClass, wordRole } from "./roles.tsx";
import { banded, sentenceChunks, tokenRole } from "./sentence.tsx";

/** A word as a row or tile sets its spelling: a search's hit, a character's word, a theme's. */
export interface HeadwordNode {
  language: string;
  /** The spelling the lexeme is shown by. */
  headword: string;
  /** The headword's first reading, or the form's when `form` is given, when it differs from the spelling shown. */
  reading?: string;
  /** The spelling to show in place of the headword: the form that uses the character a list is about. */
  form?: string;
  /** The leading sense's part-of-speech codes: the colour of a spelling set whole. */
  pos?: string[];
  /** The shown spelling's parts, when the analyzer splits it into two or more: a part the list's page is about is `marked`. */
  parts?: HeadwordParts;
  /** The character the list's page is about, marked wherever the spelling holds it. */
  mark?: string;
}

/** The spelling a row shows, and the reading over it: the form's, or the headword when the form reads as it. */
export function shownSpelling(word: HeadwordNode): { text: string; reading?: string } {
  const text = word.form ?? word.headword;
  const reading = word.reading ?? (word.form !== undefined && word.form !== word.headword ? word.headword : undefined);
  return { text, ...(reading !== undefined && { reading }) };
}

/**
 * A word's spelling with furigana over its kanji, as every list sets it. A spelling the analyzer splits into the words
 * it's made of is set as its page's headline sets it: each part in its role's colour (`tokenRole`), a grammar point's
 * in the grammar colour, and a part less common than occasional underlined in its level's hue, with the furigana the
 * analyzer read. A line breaks between parts and never inside one. A spelling of one part is set whole, in its first
 * sense's part of speech's colour, and with `wrap` breaks where `Furigana` lets a row's word break. `characters` gives
 * the kanji's readings, to split the furigana by them. A place that shows the reading apart sets no furigana. A list
 * on a node's page marks the node in the spelling, as its sentences mark it: the parts that are the page's word or spell
 * its grammar point, or the page's character, each in a mark its colour shows through.
 */
export function WordHeadword({
  word,
  characters,
  size = "md",
  wrap = false,
  furigana = true,
  className,
}: {
  word: HeadwordNode;
  characters?: Record<string, string[]>;
  size?: Exclude<keyof typeof furiganaSizes, "inherit">;
  wrap?: boolean;
  /** False for a place that shows the reading on a line of its own, as a tile does. */
  furigana?: boolean;
  className?: string;
}) {
  const lang = word.language;
  const shown = shownSpelling(word);
  const { text } = shown;
  const reading = furigana ? shown.reading : undefined;
  const whole = word.parts && word.parts.tokens.map((t) => t.text).join("") === text ? word.parts : undefined;
  const parts = whole && !furigana ? { ...whole, tokens: whole.tokens.map((token) => ({ ...token, reading: undefined })) } : whole;
  const marks = word.mark === undefined ? [] : [word.mark];
  if (!parts) {
    return (
      <Furigana
        text={text}
        reading={reading}
        segments={alignFurigana(text, reading, characters)}
        lang={lang}
        size={size}
        wrap={wrap}
        marks={marks}
        className={cn(word.pos && standingClass(wordRole(word.pos, lang)), className)}
      />
    );
  }
  const runs = sentenceRuns(parts.tokens, characters, rubySizes.sm.scale);
  return (
    <span
      lang={lang}
      className={cn("font-medium break-keep", furiganaSizes[size], className)}
      style={runs.some((r) => r.segments.some((s) => s.ruby)) ? { lineHeight: furiganaLeading } : undefined}
    >
      {sentenceChunks(parts.tokens, parts.words, parts.grammar).map((chunk) => {
        const band = chunk.word && banded(chunk, lang) ? bandClasses[bandOf(chunk.word.rating)] : undefined;
        const coloured = (token: (typeof chunk.tokens)[number], i: number) => (
          <span key={i} className={roleClasses[tokenRole(chunk.start + i, chunk, parts.grammar, lang)]}>
            <Furigana text={token.text} {...runs[chunk.start + i]} lang={lang} size="inherit" marks={marks} />
          </span>
        );
        // Adjacent marked tokens share one mark, as a sentence's do.
        const groups: { marked: boolean; at: number[] }[] = [];
        chunk.tokens.forEach((token, i) => {
          const last = groups.at(-1);
          if (last && last.marked === Boolean(token.marked)) last.at.push(i);
          else groups.push({ marked: Boolean(token.marked), at: [i] });
        });
        return (
          <span key={chunk.start} className={band}>
            {groups.map((g) =>
              g.marked ? (
                <mark key={g.at[0]} className={markClasses}>
                  {g.at.map((i) => coloured(chunk.tokens[i]!, i))}
                </mark>
              ) : (
                g.at.map((i) => coloured(chunk.tokens[i]!, i))
              ),
            )}
          </span>
        );
      })}
    </span>
  );
}
