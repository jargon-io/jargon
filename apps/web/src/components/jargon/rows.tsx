// Each kind of node as one row of a stacked list: a word, a character, a grammar point, a sentence and a translation,
// each a small version of its own page's lead, with its level as five dots at the end. Search, the homepage's themes
// and the node pages' lists stack them. A word page's written forms and senses are rows of the same frame, with no
// page of their own to link.
import { Children, Fragment, isValidElement, useId, type ComponentProps, type CSSProperties, type ReactElement, type ReactNode } from "react";
import {
  characterPath,
  entryPath,
  grammarPath,
  sentencePath,
  type CharacterHit,
  type EntryForm,
  type EntryParts,
  type EntryReading,
  type EntrySense,
  type EntrySenseTag,
  type EntrySentence,
  type ListedNode,
  type RelatedGrammarPoint,
  type Sentence,
  type Tag,
  type UsageLabels,
} from "../../api.ts";
import { Badge } from "../ui/badge.tsx";
import { cn } from "../../lib/utils.ts";
import { Code, Codes } from "./data.tsx";
import { Furigana, alignFurigana, furiganaLines } from "./furigana.tsx";
import { Glyph } from "./glyph.tsx";
import { formLevel, shareLevel, uncountedTags } from "../../levels.ts";
import { Dots, dotsWidth, LevelDots, LevelNote, type RatedKind } from "./frequency.tsx";
import { roleClasses } from "./roles.tsx";
import { ListedSentence, listedTranslation } from "./sentence.tsx";
import { MarkJapanese } from "./text.tsx";
import { SpeechControl, speakerOf } from "./speech.tsx";
import { TokenizedText } from "./outline.tsx";
import { WordHeadword, shownSpelling, type HeadwordNode } from "./headword.tsx";

/** A word as a row shows it: a search's hit, a character's word with the form that uses the character, a theme's. */
export interface WordNode extends HeadwordNode {
  sourceId: string;
  ref: string;
  /** The first gloss of the sense the row names. */
  gloss?: string;
  /** The labels every sense of the word has. */
  labels?: UsageLabels;
}

/**
 * The frame every row shares, whatever its kind: one link to the node's page, the kind's own lead in `children`, why
 * the list shows it in `reason` under that, then its level as five dots. One focus stop, and pointing at it lights the
 * row. A new kind of row is a component that draws its lead inside this frame: it passes its node's page, its rating
 * and the reason through, and adds a case to `NodeRow` and `ListedNode` when search or a theme lists it.
 */
//
// A part of a page that has no page of its own, a word's written form or sense, is a row with no `href`: it links
// nothing as a whole. Its `level` takes the dots' place when its level isn't a rating: a form's or a sense's own dots,
// or a note that says why it has none. `null` leaves the place out.
export function RowFrame({
  href,
  rating,
  kind,
  level,
  reason,
  side,
  children,
}: {
  href?: string;
  rating?: number;
  /** The kind of node the rating is a level of, which cuts and names it (`LevelDots`). */
  kind?: RatedKind;
  level?: ReactNode;
  reason?: ReactNode;
  /** A control under the dots, in their column, which widens to hold it: a sentence's play chip. It needs an `href`. */
  side?: ReactNode;
  children: ReactNode;
}) {
  const lead = (
    <>
      {children}
      {reason && <RowLine>{reason}</RowLine>}
    </>
  );
  const dotsId = useId();
  const dots = level === undefined ? <LevelDots {...(rating !== undefined && { rating })} {...(kind && { kind })} /> : level;
  const body = (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 [overflow-wrap:anywhere]">{lead}</span>
      {dots}
    </>
  );
  if (href === undefined) return <span className="flex items-start gap-3 px-1 py-2">{body}</span>;
  if (side !== undefined) {
    // A link can't hold another, so the row's link is its lead, stretched over the row behind everything in it, and the
    // control sits in the row's layout over it. `isolate` keeps the stretch above the row's own background. A press on
    // the dots or beside the control goes through to the link, and the link is named by its lead and the dots' level, as
    // it would be holding them, so the dots are hidden from a screen reader as a second mention. Their tooltip is lost.
    // The control takes a press, and so does its press area past its box, not the span around it.
    return (
      <span className="relative isolate flex h-full items-start gap-3 rounded-sm px-1 py-2 hover:bg-accent has-[[data-row]:focus-visible]:ring-2 has-[[data-row]:focus-visible]:ring-ring">
        <a id={`${dotsId}-row`} href={href} data-row="" aria-labelledby={`${dotsId}-row ${dotsId}`} className="flex min-w-0 flex-1 flex-col gap-0.5 outline-none [overflow-wrap:anywhere] after:absolute after:inset-0 after:-z-10">
          {lead}
        </a>
        {/* The dots keep to the right end, where a row without a control has them. */}
        <span className="pointer-events-none flex shrink-0 flex-col items-end gap-1 [&>*]:self-end [&>.contents>*]:self-end">
          <span id={dotsId} aria-hidden className="contents">
            {dots}
          </span>
          <span className="flex [&>*]:pointer-events-auto">{side}</span>
        </span>
      </span>
    );
  }
  return (
    <a
      href={href}
      // As tall as its cell, which the row beside it can make taller, so the lit row reaches the rules. The lead keeps
      // to the top, in line with that row's, and the dots sit at the top right (`Dots` puts itself there).
      className="flex h-full items-start gap-3 rounded-sm px-1 py-2 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
    >
      {body}
    </a>
  );
}

/** Text set with furigana, read by a screen reader as `text`: a word with its reading after it, a sentence alone. */
function Spoken({ text, lang, children }: { text: string; lang: string; children: ReactNode }) {
  return (
    <span lang={lang}>
      <span aria-hidden>{children}</span>
      <span lang={lang} className="sr-only">
        {text}
      </span>
    </span>
  );
}

/**
 * The quiet mark on what a model made: a small muted icon whose title names the model, so it's never read as
 * a person's. The footer and `/models` credit the model. The icon is lucide's `bot`, which says a machine made it,
 * picked from a gallery of 12, as shadcn/ui's icons are lucide's. `label` names what the model made and the
 * model: a translation (`MachineMark`) or a recording (`VoiceMark` in `speech.tsx`).
 */
export function ModelMark({ label, className }: { label: string; className?: string }) {
  return (
    <span title={label} className={cn("inline-flex shrink-0 text-muted-foreground", className)}>
      <svg
        role="img"
        aria-label={label}
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-[0.8em] min-h-3 min-w-3"
      >
        <path d="M12 8V4H8" />
        <rect width="16" height="12" x="4" y="8" rx="2" />
        <path d="M2 14h2" />
        <path d="M20 14h2" />
        <path d="M15 13v2" />
        <path d="M9 13v2" />
      </svg>
    </span>
  );
}

/** The mark on a translation a model made, after its text. */
export function MachineMark({ translation }: { translation: { machine?: string } }) {
  if (!translation.machine) return null;
  return <ModelMark label={`Machine translation by ${translation.machine}`} className="ml-1.5 align-[-0.1em]" />;
}

/** A row's line under its lead, small and muted: a gloss, a translation, why a list shows it. */
export function RowLine({ children, lang }: { children: ReactNode; lang?: string }) {
  return (
    <span lang={lang} className="text-sm text-muted-foreground">
      {children}
    </span>
  );
}

/**
 * A word as its page leads with it, smaller: the spelling with furigana over each kanji, then its meaning. Both show
 * always, so a row tells apart the words a list spells the same: 病 read やまい from 病 read びょう by the furigana, and
 * the particle が from the conjunction が by the gloss. `characters` gives the kanji's readings, to split the furigana
 * by them, as a character's page does.
 */
export function WordRow({ word, rating, characters, children }: { word: WordNode; rating?: number; characters?: Record<string, string[]>; children?: ReactNode }) {
  const { text, reading } = shownSpelling(word);
  return (
    <RowFrame href={entryPath(word)} rating={rating} reason={children}>
      {/* The meaning sits on the word's baseline, its text's: the furigana are out of the flow, so they don't move it. */}
      <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <Spoken text={reading && reading !== text ? `${text} ${reading}` : text} lang={word.language}>
          <WordHeadword word={word} characters={characters} wrap />
        </Spoken>
        {word.gloss && <span className="text-base">{word.gloss}</span>}
        {word.labels && (
          <span>
            <UsageBadges labels={word.labels} />
          </span>
        )}
      </span>
    </RowFrame>
  );
}

/** A character as its page leads with it, smaller: its tile, then its meanings, the first leading, and its readings. */
export function CharacterRow({ character, rating, children }: { character: CharacterHit; rating?: number; children?: ReactNode }) {
  const lang = character.language ?? "ja";
  const [first, ...rest] = character.meanings;
  return (
    <RowFrame href={characterPath(character.text)} rating={rating} kind="character" reason={children}>
      <span className="flex items-start gap-3">
        <Glyph text={character.text} lang={lang} size="sm" />
        <span className="flex min-w-0 flex-col gap-0.5">
          {first && (
            <span lang="en" className="text-base">
              {first}
              {rest.length > 0 && <span className="text-muted-foreground">{` · ${rest.join(" · ")}`}</span>}
            </span>
          )}
          {character.readings.length > 0 && <RowLine lang={lang}>{character.readings.join(lang === "ja" ? "、" : ", ")}</RowLine>}
        </span>
      </span>
    </RowFrame>
  );
}

/** A grammar point as its page heads it, smaller: its pattern in the grammar colour and the first sentence of its explanation. */
export function GrammarRow({ point, rating, children }: { point: RelatedGrammarPoint; rating?: number; children?: ReactNode }) {
  return (
    <RowFrame href={grammarPath(point)} rating={rating} kind="grammar" reason={children}>
      <span className="flex flex-wrap items-baseline gap-x-2">
        <span lang={point.language} className={cn("text-2xl font-medium", roleClasses.grammar)}>
          {point.pattern}
        </span>
      </span>
      {point.summary && (
        <RowLine lang="en">
          <MarkJapanese text={point.summary} />
        </RowLine>
      )}
    </RowFrame>
  );
}

/** A sentence's dots: its level as the dataset cuts it, with its rating in their label. */
function SentenceDots({ sentence }: { sentence: { rating?: number; level?: number } }) {
  return <LevelDots {...(sentence.rating !== undefined && { rating: sentence.rating })} {...(sentence.level !== undefined && { level: sentence.level })} kind="sentence" />;
}

/**
 * A sentence as its page sets it, smaller: the annotated line, with furigana and its words and grammar in their colours
 * and the list's word, pattern or query marked, then the one translation every list shows (`listedTranslation`). Its
 * level is its rating's. Its first recording's play chip sits under the dots (`SpeechControl`), and the column widens to
 * hold it, so the text narrows by the speaker's name.
 */
export function SentenceRow({ sentence, children }: { sentence: EntrySentence; children?: ReactNode }) {
  const translation = listedTranslation(sentence);
  const speech = sentence.speech?.[0];
  return (
    <RowFrame href={sentencePath(sentence)} level={<SentenceDots sentence={sentence} />} reason={children} {...(speech && { side: <SpeechControl speech={speech} /> })}>
      <Spoken text={sentence.text} lang={sentence.language}>
        <ListedSentence sentence={sentence} />
      </Spoken>
      {sentence.labels && (
        <span>
          <UsageBadges labels={sentence.labels} />
        </span>
      )}
      {translation && (
        <RowLine lang={translation.language}>
          {translation.text}
          <MachineMark translation={translation} />
        </RowLine>
      )}
    </RowFrame>
  );
}

/**
 * A translation as its sentence's page lists it, under the sentence it translates: its text at reading size, and the
 * sentence small under it. It links to that sentence's page, which credits both, and takes the sentence's level. With
 * no `sentence`, as on that page itself, it's the text alone, and links nothing.
 */
export function TranslationRow({ translation, sentence }: { translation: Sentence; sentence?: Sentence & { rating?: number; level?: number } }) {
  const text = (
    <span lang={translation.language} className="text-base">
      {translation.text}
      <MachineMark translation={translation} />
    </span>
  );
  if (!sentence) {
    return (
      <span className="flex items-start gap-3 px-1 py-2">
        <span className="min-w-0 flex-1">{text}</span>
        <LevelDots />
      </span>
    );
  }
  return (
    <RowFrame href={sentencePath(sentence)} level={<SentenceDots sentence={sentence} />}>
      {text}
      <RowLine lang={sentence.language}>{sentence.text}</RowLine>
    </RowFrame>
  );
}

/** A node of any kind as its row. `children` add a line under the row's lead. */
export function NodeRow({ node, children }: { node: ListedNode; children?: ReactNode }) {
  if (node.kind === "word") return <WordRow word={node.word} rating={node.rating}>{children}</WordRow>;
  if (node.kind === "character") return <CharacterRow character={node.character} rating={node.rating}>{children}</CharacterRow>;
  if (node.kind === "grammar") return <GrammarRow point={node.grammar} rating={node.rating}>{children}</GrammarRow>;
  return <SentenceRow sentence={{ ...node.sentence, ...(node.rating !== undefined && { rating: node.rating }) }}>{children}</SentenceRow>;
}

/** The key a list gives a node's row. */
export function nodeKey(node: ListedNode): string {
  if (node.kind === "word") return `word/${node.word.sourceId}/${node.word.ref}`;
  if (node.kind === "character") return `character/${node.character.text}`;
  if (node.kind === "grammar") return `grammar/${node.grammar.slug}`;
  return `sentence/${node.sentence.sourceId}/${node.sentence.ref}`;
}

/**
 * Rows stacked, split by rules: every list of rows. One column on a phone, two on a wide screen, filled down the left
 * first, so the order reads the same as on a phone's one column. A row that would wrap past `spanLines` lines in one
 * column spans both (`rowLines` estimates it from the row's props and `column`), and so does a row that would be left without a
 * partner beside it before one that spans (`stackPlaces`). A ranked list fills row by row instead (`fill`), with the
 * same spans (`rowSpans`).
 */
export function NodeStack({
  label,
  column = wideColumn,
  fill = "columns",
  span,
  className,
  children,
}: {
  label?: string;
  /** One column's width on a wide screen, in px, which the rows' lines are estimated in: a page narrower or wider than the wide pages' main column passes its own. */
  column?: number;
  /** `rows` fills a wide screen row by row, place 2 beside place 1: a ranked list, read across. */
  fill?: "columns" | "rows";
  /** The rows that span both columns whatever their length, by place: an item larger than a row, as a grammar point's explanation. */
  span?: readonly boolean[];
  className?: string;
  children: ReactNode;
}) {
  const rows = Children.toArray(children);
  const long = rows.map((row, i) => !!span?.[i] || rowLines(row, column) > spanLines);
  const places = fill === "columns" ? stackPlaces(long) : undefined;
  // Read across, the grid places each row in turn, and a row that spans takes a line of its own.
  const wide = fill === "rows" ? rowSpans(long) : undefined;
  return (
    <ol aria-label={label} className={cn("grid grid-cols-[minmax(0,1fr)] gap-x-8 lg:grid-cols-2", className)}>
      {rows.map((row, i) => (
        <li
          key={isValidElement(row) && row.key !== null ? row.key : i}
          // Placed on a wide screen only: on a phone the rows stack in the list's order.
          style={places && ({ "--row": places[i]!.row, "--column": places[i]!.column } as CSSProperties)}
          className={cn("border-b", places && "lg:[grid-column:var(--column)] lg:[grid-row:var(--row)]", wide?.[i] && "lg:col-span-2")}
        >
          {row}
        </li>
      ))}
    </ol>
  );
}

/** How many lines a row may take in one column of a stack before it spans both. */
export const spanLines = 3;

/**
 * Where each row of a stack sits on a wide screen, given which rows are too long for one column: its grid row, and its
 * column, `1 / -1` for both. The rows between two that span fill two columns down the left first, as a stack without
 * any does. A run of them that's odd before a row that spans would leave a gap beside its last row, so that row spans
 * too: two rows where the second is long both span. A lone row after the last that spans spans as well. A stack with
 * no long row is placed as two columns, the left holding the first half, rounded up.
 */
export function stackPlaces(long: readonly boolean[]): { row: number; column: string }[] {
  const wide = [...long];
  if (wide.some(Boolean)) {
    let start = 0;
    for (let i = 0; i <= wide.length; i++) {
      if (i < wide.length && !wide[i]) continue;
      const run = i - start;
      if (run % 2 === 1 && (i < wide.length || run === 1)) wide[i - 1] = true;
      start = i + 1;
    }
  }
  const places: { row: number; column: string }[] = [];
  let row = 1;
  let i = 0;
  while (i < wide.length) {
    if (wide[i]) {
      places.push({ row: row++, column: "1 / -1" });
      i++;
      continue;
    }
    let end = i;
    while (end < wide.length && !wide[end]) end++;
    const half = Math.ceil((end - i) / 2);
    for (let j = 0; j < end - i; j++) places.push(j < half ? { row: row + j, column: "1" } : { row: row + j - half, column: "2" });
    row += half;
    i = end;
  }
  return places;
}

/**
 * Which rows of a stack read across span both columns, given which are too long for one: those, and a row that would
 * sit alone in the left column before one that spans, so no gap is left beside it. The last row may sit alone.
 */
export function rowSpans(long: readonly boolean[]): boolean[] {
  const wide = [...long];
  let column = 0;
  for (let i = 0; i < wide.length; i++) {
    if (wide[i]) column = 0;
    else if (column === 0 && wide[i + 1]) wide[i] = true;
    else column = 1 - column;
  }
  return wide;
}

/**
 * One column of a stack on a wide screen, in px, by where the stack sits: the main column of a node's page, an entry's,
 * a character's, a grammar point's or a sentence's; a page in the reading column with no well, as search; and a theme's
 * panel across the homepage.
 */
export const wideColumn = 328;
export const readingColumn = 352;
export const themeColumn = 459;

// What a row takes from its column beside its text: its padding, the gap before its level dots, and the dots.
const rowInset = 58;

const fullWidth = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/u;

/**
 * About how wide `text` sets at `size` px: a full-width character (kana, kanji, CJK punctuation) an em, a space or a
 * narrow letter or mark about a third, a capital or an m or w three quarters, any other letter a little over half.
 */
function textWidth(text: string, size: number): number {
  let ems = 0;
  for (const c of text) {
    if (fullWidth.test(c)) ems += 1;
    else if (/[\s.,;:!'()|\-ijlft r]/.test(c)) ems += 0.3;
    else if (/[A-Zmw]/.test(c)) ems += 0.75;
    else ems += 0.55;
  }
  return ems * size;
}

/** Whether most of `text` is full-width, so it breaks between any two characters, not between words. */
function breaksAnywhere(text: string): boolean {
  const chars = [...text];
  return chars.filter((c) => fullWidth.test(c)).length * 2 > chars.length;
}

/**
 * A run of a row's text that starts its own line: its text, at `size` px, after `extra` px of boxes on its lines. A
 * `lead` is the word the run follows on its line: a word wider than the column wraps on lines of its own (`Furigana`'s
 * `wrap`), and the run starts under it.
 */
interface Block {
  text: string;
  size: number;
  extra?: number;
  lead?: { text: string; size: number };
}

/**
 * A row's text as its lines are estimated: its blocks, with `inset` px more of the column taken beside them.
 */
interface RowText {
  blocks: Block[];
  inset?: number;
  /** px the column beside the lead takes past the dots, as a sentence's play chip does: the reason line narrows by it too. */
  side?: number;
}

/** About how many lines blocks take in a column `column` px wide, `inset` px of it taken beside them. */
function textLines(blocks: Block[], column: number, inset = 0): number {
  const width = column - rowInset - inset;
  return blocks.reduce((sum, { text, size, extra = 0, lead }) => {
    // Text in words breaks between them, so a line of it leaves about half a word empty at its end, a word of about
    // six letters at half an em. Kana and kanji break between any two. A line holds a character at least.
    const line = Math.max(size, breaksAnywhere(text) ? width : width - 1.5 * size);
    // A lead that fits takes its width and a gap from the run's first line. One that doesn't breaks between any two
    // characters, and the run, when there is one, starts the line after.
    const head = lead ? textWidth(lead.text, lead.size) : 0;
    if (lead && head > width) return sum + Math.ceil(head / Math.max(lead.size, width)) + (text || extra ? Math.max(1, Math.ceil((textWidth(text, size) + extra) / line)) : 0);
    return sum + Math.max(1, Math.ceil((textWidth(text, size) + extra + (lead ? head + 12 : 0)) / line));
  }, 0);
}

/**
 * About how many lines a row takes in one column of a stack on a wide screen, `column` px wide, from the props of its
 * kind's row. A row of a kind it doesn't know takes one.
 */
export function rowLines(row: ReactNode, column = wideColumn): number {
  if (!isValidElement(row)) return 1;
  const text = rowText(row);
  if (!text) return 1;
  const { blocks, inset = 0, side = 0 } = text;
  // A line the list adds under the row, as search adds why a result matched: as long as its text, when it's text. It
  // sits under the row's lead, as wide as the column beside the dots leaves it.
  const { children } = row.props as { children?: ReactNode };
  const reason = !children ? 0 : typeof children === "string" ? textLines([{ text: children, size: 14 }], column, side) : 1;
  return textLines(blocks, column, inset + side) + reason;
}

function rowText(row: ReactElement): RowText | undefined {
  const props: unknown = row.props;
  if (row.type === SenseRow) return senseText((props as SenseRowProps).sense, (props as SenseRowProps).lead);
  if (row.type === SentenceRow) return sentenceText((props as ComponentProps<typeof SentenceRow>).sentence);
  if (row.type === WordRow) return wordText((props as ComponentProps<typeof WordRow>).word);
  if (row.type === CharacterRow) return characterText((props as ComponentProps<typeof CharacterRow>).character);
  if (row.type === GrammarRow) return grammarText((props as ComponentProps<typeof GrammarRow>).point);
  if (row.type === TranslationRow) {
    const { translation, sentence } = props as ComponentProps<typeof TranslationRow>;
    return translationText(translation, sentence);
  }
  if (row.type === NodeRow) return nodeText((props as ComponentProps<typeof NodeRow>).node);
  if (row.type === FormRow) return formText((props as ComponentProps<typeof FormRow>).form);
  if (row.type === ReadingRow) return readingText((props as ComponentProps<typeof ReadingRow>).reading);
  return undefined;
}

function nodeText(node: ListedNode): RowText {
  if (node.kind === "word") return wordText(node.word);
  if (node.kind === "character") return characterText(node.character);
  if (node.kind === "grammar") return grammarText(node.grammar);
  return sentenceText(node.sentence);
}

type SenseRowProps = ComponentProps<typeof SenseRow>;

function senseText(sense: EntrySense, lead = false): RowText {
  const size = lead ? 20 : 16;
  const glosses = sense.glosses.map((g) => g.text + (g.type ? ` (${g.type})` : "")).join("; ");
  // The first gloss is set a weight heavier. A code is a small outlined box, a field or a dialect a filled badge with
  // its name, each after a space.
  const heavier = textWidth(sense.glosses[0]?.text ?? "", size) * 0.05;
  const tags = [...sense.partsOfSpeech.map((t) => ({ ...t, kind: "pos" })), ...sense.tags].reduce(
    (w, t) => w + textWidth(t.kind === "field" || t.kind === "dialect" ? t.description : t.code, 12) + 16,
    0,
  );
  const restricted = [...sense.forms, ...sense.readings];
  const only = restricted.length > 0 ? textWidth(`Only as ${restricted.join("、")}`, 12) + 4 : 0;
  // Its number takes 1.5rem and a gap from the line.
  return { blocks: [{ text: glosses, size, extra: heavier + tags + only }], inset: 32 };
}

function sentenceText(sentence: EntrySentence): RowText {
  const translation = listedTranslation(sentence);
  const blocks = [{ text: sentence.text, size: 18 }, ...(translation ? [{ text: translation.text, size: 14 }] : [])];
  // A recording's play chip sits under the dots, in their column, and widens it past them by what it holds beyond its
  // icon: its gaps, the speaker's name up to `max-w-20` and a model's mark (`SpeechControl`).
  const speech = sentence.speech?.[0];
  if (!speech) return { blocks };
  const name = speakerOf(speech);
  const chip = 14 + (name ? 4 + Math.min(80, textWidth(name, 12)) : 0) + (speech.machine ? 4 + 12 : 0);
  return { blocks, side: Math.max(0, chip - 38) };
}

function wordText(word: WordNode): RowText {
  // The gloss follows the word on its line while it fits. A word wider than the column wraps, and the gloss starts under it.
  const lead = { text: word.form ?? word.headword, size: 24 };
  return { blocks: [word.gloss ? { text: word.gloss, size: 16, lead } : lead] };
}



// A tag is a small outlined box after a gap.
const tagsWidth = (tags: Tag[]) => tags.reduce((w, t) => w + textWidth(t.code, 12) + 16, 0);

function formText(form: EntryForm): RowText {
  // Its tags follow the form on its line while they fit. A note in the dots' place, as "Search only", is wider than them.
  const said = new Set(uncountedTags.flatMap(([tags]) => tags));
  const noted = form.tags.some((t) => said.has(t.code));
  return { blocks: [{ text: "", size: 12, extra: tagsWidth(form.tags.filter((t) => !said.has(t.code))), lead: { text: form.text, size: 18 } }], inset: noted ? 28 : 0 };
}

function readingText(reading: EntryReading): RowText {
  const others = reading.forms.filter((form) => form !== reading.text);
  const restricted = reading.restricted ? `Restricted to ${(others.length > 0 ? others : reading.forms).join("、")}` : "";
  return { blocks: [{ text: restricted, size: 16, extra: tagsWidth(reading.tags), lead: { text: reading.text, size: 18 } }] };
}

function characterText(character: CharacterHit): RowText {
  const readings = character.readings.length > 0 ? [{ text: character.readings.join("、"), size: 14 }] : [];
  // Its tile and a gap before the text.
  return { blocks: [{ text: character.meanings.join(" · "), size: 16 }, ...readings], inset: 60 };
}

function grammarText(point: RelatedGrammarPoint): RowText {
  const pattern = { text: point.pattern, size: 24, extra: 0 };
  return { blocks: [pattern, ...(point.summary ? [{ text: point.summary, size: 14 }] : [])] };
}

function translationText(translation: Sentence, sentence?: Sentence): RowText {
  return { blocks: [{ text: translation.text, size: 16 }, ...(sentence ? [{ text: sentence.text, size: 14 }] : [])] };
}

/** Sentences as a stack of their rows: an entry's, a character's, a grammar point's. */
export function SentenceRows({
  sentences,
  label = "Sentences",
  column,
  className,
}: {
  sentences: EntrySentence[];
  label?: string;
  column?: number;
  className?: string;
}) {
  return (
    <NodeStack label={label} column={column} className={className}>
      {sentences.map((s) => (
        <SentenceRow key={`${s.sourceId}/${s.ref}`} sentence={s} />
      ))}
    </NodeStack>
  );
}

/** A sense's glosses: the first in the text's weight, the rest muted after it. */
function Glosses({ sense, lead }: { sense: EntrySense; lead?: boolean }) {
  const [first, ...rest] = sense.glosses;
  if (!first) return null;
  return (
    <span>
      <span lang={first.language} className={cn("font-medium", lead && "text-xl tracking-tight")}>
        {first.text}
      </span>
      {first.type && <span className="text-muted-foreground"> ({first.type})</span>}
      {rest.map((g, i) => (
        <span key={i} lang={g.language} className="text-muted-foreground">
          {"; "}
          {g.text}
          {g.type && ` (${g.type})`}
        </span>
      ))}
    </span>
  );
}

/** The order a sense's tags follow its glosses in, by kind: its parts of speech, register and usage, then subject field and dialect. */
const kindOrder = ["pos", "usage", "field", "dialect"];

/**
 * Descriptions a source gives a part of speech that read as something else, and what they show as. JMdict's "common
 * noun" is the kind of noun, not how often it's used: a level says that.
 */
const posDescriptions: Record<string, string> = { "noun (common) (futsuumeishi)": "noun" };

/** The axes a label names a value of, in the order a sense shows them, each read out under its name. */
const labelAxes = [
  ["register", "Register"],
  ["currency", "Currency"],
  ["attitude", "Attitude"],
] as const;

/**
 * Where, how and when a sense or a word is used, by name, whichever source's tag said it: its register, currency and
 * attitude, then its varieties, each a place or a group, in a filled badge, "Kansai", "Internet". `axes` or
 * `varieties` alone shows only those. Each is an inline box after a space, as a sense's tags are.
 */
export function UsageBadges({ labels, show = "all" }: { labels?: UsageLabels; show?: "all" | "axes" | "varieties" }) {
  if (!labels) return null;
  const named = show === "varieties" ? [] : labelAxes.flatMap(([axis, name]) => (labels[axis] ?? []).map((value) => ({ axis, name, value })));
  const varieties = show === "axes" ? [] : (labels.varieties ?? []);
  return (
    <>
      {named.map(({ axis, name, value }) => (
        <Fragment key={`${axis}:${value}`}>
          {" "}
          <Badge variant="outline" className="align-baseline font-normal">
            <span className="sr-only">{name}: </span>
            {value}
          </Badge>
        </Fragment>
      ))}
      {varieties.map((variety) => (
        <Fragment key={`variety:${variety.code}`}>
          {" "}
          <Badge variant="secondary" className="align-baseline font-normal">
            <span className="sr-only">{variety.kind === "group" ? "Used by: " : "Used in: "}</span>
            {variety.name}
          </Badge>
        </Fragment>
      ))}
    </>
  );
}

/**
 * A sense's tags, by kind, each kind shown one way: a part of speech or a usage tag (a usage note) as its code,
 * described on hover or focus; a subject field or a dialect as its name, in a filled badge. A tag that says where,
 * how or when the sense is used, or what its speaker thinks, shows as its labels' names in its place (`UsageBadges`):
 * the register, currency and attitude after the parts of speech, and the variety where a dialect would be. Every
 * sense shows all of its own, those every sense of the word has among them.
 */
function SenseTags({ sense, lang }: { sense: EntrySense; lang: string }) {
  const tags = [
    ...sense.partsOfSpeech.map((t) => ({ ...t, description: posDescriptions[t.description] ?? t.description, kind: "pos" })),
    ...sense.tags.filter((t) => !t.labelled),
  ];
  const rank = (tag: EntrySenseTag) => (kindOrder.indexOf(tag.kind) + 1 || kindOrder.length + 1);
  // A stable sort: tags of one kind keep the source's order.
  tags.sort((a, b) => rank(a) - rank(b));
  const only = [...sense.forms, ...sense.readings];
  const shown = (of: EntrySenseTag[]) =>
    of.map((tag) => (
      <Fragment key={`${tag.kind}:${tag.code}`}>
        {" "}
        <SenseTag tag={tag} />
      </Fragment>
    ));
  // Each tag is an inline box after a space, so the run wraps as words do: it stays on the gloss's last line while it fits.
  return (
    <>
      {shown(tags.filter((t) => t.kind === "pos"))}
      <UsageBadges labels={sense.labels} show="axes" />
      {shown(tags.filter((t) => t.kind !== "pos"))}
      <UsageBadges labels={sense.labels} show="varieties" />
      {only.length > 0 && (
        <>
          {" "}
          <span className="text-xs text-muted-foreground">
            Only as <span lang={lang}>{only.join(lang === "ja" ? "、" : ", ")}</span>
          </span>
        </>
      )}
    </>
  );
}

/** One sense tag, shown by its kind's rule (`SenseTags`). */
function SenseTag({ tag }: { tag: EntrySenseTag }) {
  if (tag.kind === "field" || tag.kind === "dialect") {
    return (
      <Badge variant="secondary" className="align-baseline font-normal">
        <span className="sr-only">{tag.kind === "field" ? "Field: " : "Dialect: "}</span>
        {tag.description}
      </Badge>
    );
  }
  return <Code tag={tag} />;
}

/**
 * A sense's level, by how often it's the sense used: its share of the word's sentences with a sense chosen, cut by
 * `shareLevel`. A sense no sentence has says so in place of the dots.
 */
export function SenseLevel({ sense }: { sense: EntrySense }) {
  if (!sense.usage) return <LevelNote>No sentences</LevelNote>;
  const { sentences, share } = sense.usage;
  const level = shareLevel(share);
  const percent = share >= 0.01 ? `${Math.round(share * 100)}%` : "under 1%";
  return <Dots level={level} label={`Level ${level} of 5: the sense in ${sentences.toLocaleString("en")} sentences, ${percent} of those with a sense chosen`} />;
}

/**
 * One sense as a row of the row family (`RowFrame`): its number, its glosses with its tags as one run, and, with
 * `level`, its level at the end. A sense has no page, so the row links nothing.
 */
export function SenseRow({ sense, n, lang = "ja", lead = false, level = false }: { sense: EntrySense; n: number; lang?: string; lead?: boolean; level?: boolean }) {
  return (
    <RowFrame level={level ? <SenseLevel sense={sense} /> : null}>
      <span className="grid grid-cols-[1.5rem_1fr] gap-x-2">
        <span className={cn("text-sm text-muted-foreground tabular-nums", lead ? "pt-1.5" : "pt-0.5")}>{n}</span>
        <p>
          <Glosses sense={sense} lead={lead} />
          <SenseTags sense={sense} lang={lang} />
        </p>
      </span>
    </RowFrame>
  );
}

/**
 * A lexeme's senses as a list, in the order given, each numbered by its number in the source's order, or from `start`
 * for a sense with none. An entry gives them the most used first, so the numbers show the reordering. Each sense's tags follow its
 * glosses as one run: nothing heads the list or a part of it. `lead` sets sense 1 large, as the word's main meaning,
 * and `levels` ends each row with its level.
 */
export function SenseList({
  senses,
  label,
  fill,
  lang = "ja",
  lead = false,
  levels = false,
  start = 1,
  className,
}: {
  senses: EntrySense[];
  label?: string;
  /** `rows` reads a wide screen across, place 2 beside place 1, as a ranked list does. */
  fill?: "columns" | "rows";
  lang?: string;
  lead?: boolean;
  levels?: boolean;
  start?: number;
  className?: string;
}) {
  return (
    <NodeStack label={label} fill={fill} className={className}>
      {senses.map((sense, i) => {
        const n = sense.number ?? start + i;
        return <SenseRow key={n} sense={sense} n={n} lang={lang} lead={lead && n === 1} level={levels} />;
      })}
    </NodeStack>
  );
}

/**
 * A form's or a reading's text at reading size, in the lines a text with furigana keeps whether it has any or not, so
 * a form row and the reading row beside it share their height, baseline and rule.
 */
function ReadingLine({ lang, children }: { lang: string; children: ReactNode }) {
  return (
    <span lang={lang} className="inline-block text-lg" style={furiganaLines()}>
      {children}
    </span>
  );
}

/**
 * One written form as a row of the row family (`RowFrame`): the form with furigana from its reading (`form.reading`), each character
 * with a page linked, its tags but those its level already says, and its level at the end. A form has no page of its
 * own, so the row links nothing but its characters.
 */
export function FormRow({
  form,
  lang = "ja",
  characterReadings = {},
  tokenized,
}: {
  form: EntryForm;
  lang?: string;
  characterReadings?: Record<string, string[]>;
  /** The form as the analyzer reads it, when it splits it into words: set like a sentence's headline. */
  tokenized?: EntryParts;
}) {
  const level = formLevel(form, form.reading ? [form.reading] : []);
  const said = new Set(uncountedTags.flatMap(([tags]) => tags));
  return (
    <RowFrame
      level={level === null ? <span className={cn(dotsWidth, "shrink-0")} /> : "note" in level ? <LevelNote>{level.note}</LevelNote> : <Dots level={level.level} label={level.label} />}
    >
      <span className="flex flex-wrap items-center gap-2">
        {tokenized ? (
          // It sets the lines `ReadingLine` sets itself.
          <TokenizedText tokens={tokenized.tokens} words={tokenized.words} grammar={tokenized.grammar} characters={characterReadings} lang={lang} className="text-lg" />
        ) : (
          <ReadingLine lang={lang}>
            <Furigana
              text={form.text}
              segments={alignFurigana(form.text, form.reading?.text, characterReadings)}
              links={form.characters}
              lang={lang}
              size="sm"
              wrap
              className="font-normal"
            />
          </ReadingLine>
        )}
        <Codes tags={form.tags.filter((t) => !said.has(t.code))} />
      </span>
    </RowFrame>
  );
}

/**
 * A word's written forms as a stack of their rows (`FormRow`), each the analyzer splits set by its tokens. The stack has
 * the page's width, two columns on a wide screen as every stack of rows has, so a form sits on one line with its level
 * or its note at the row's end.
 */
export function FormList({
  forms,
  lang = "ja",
  characterReadings = {},
  tokenized = [],
  className,
}: {
  forms: EntryForm[];
  lang?: string;
  characterReadings?: Record<string, string[]>;
  tokenized?: EntryParts[];
  className?: string;
}) {
  return (
    <NodeStack label="Written forms" className={className}>
      {forms.map((form) => (
        <FormRow
          key={form.text}
          form={form}
          lang={lang}
          characterReadings={characterReadings}
          tokenized={tokenized.find((t) => t.text === form.text)}
        />
      ))}
    </NodeStack>
  );
}

/** One reading as a row in the written forms' lines (`ReadingLine`): its tags, and the forms it's restricted to. */
export function ReadingRow({ reading, lang = "ja" }: { reading: EntryReading; lang?: string }) {
  // The forms but its own kana spelling, which the page doesn't list beside a form it reads, unless that's the only one.
  const others = reading.forms.filter((form) => form !== reading.text);
  return (
    <RowFrame level={null}>
      <span className="flex flex-wrap items-center gap-2">
        <ReadingLine lang={lang}>{reading.text}</ReadingLine>
        <Codes tags={reading.tags} />
        {reading.restricted && (
          <span className="text-sm text-muted-foreground">
            Restricted to{" "}
            <span lang={lang} className="text-base">
              {(others.length > 0 ? others : reading.forms).join(lang === "ja" ? "、" : ", ")}
            </span>
          </span>
        )}
      </span>
    </RowFrame>
  );
}

/**
 * A word's readings as a stack of their rows (`ReadingRow`), under its written forms at the page's width: two columns on
 * a wide screen, a reading's tags and its restriction on its line.
 */
export function ReadingList({ readings, lang = "ja", className }: { readings: EntryReading[]; lang?: string; className?: string }) {
  return (
    <NodeStack label="Readings" className={className}>
      {readings.map((r) => (
        <ReadingRow key={r.text} reading={r} lang={lang} />
      ))}
    </NodeStack>
  );
}
