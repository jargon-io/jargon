// Furigana over the characters they read, not over the whole word: 食(た)べる, 学(がく)生(せい), 梅雨(つゆ).
import { Fragment, useId, type CSSProperties, type ReactNode } from "react";
import { Tooltip, TooltipContent } from "../ui/tooltip.tsx";
import { characterPath } from "../../links.ts";
import { cn } from "../../lib/utils.ts";
import { readingShapes, toHiragana } from "./readings.ts";
import { markClasses } from "./roles.tsx";

/** A run of a word's text, with the kana that read it when it's kanji. */
export interface RubySegment {
  text: string;
  ruby?: string;
}

/**
 * A word split into runs by JmdictFurigana's notation: `0:がく;1:せい` puts がく over the first character and せい over
 * the second, `0-1:つゆ` puts つゆ over the first two. Characters no run covers, such as okurigana, stay as plain runs.
 */
export function rubySegments(text: string, furigana: string): RubySegment[] {
  const chars = [...text];
  const runs = new Map<number, { end: number; ruby: string }>();
  for (const part of furigana.split(";")) {
    const match = /^(\d+)(?:-(\d+))?:(.+)$/.exec(part);
    if (!match) continue;
    const start = Number(match[1]);
    const end = Number(match[2] ?? match[1]);
    // A run outside the word, or one that ends before it starts, is left out rather than read backwards.
    if (end < start || end >= chars.length) continue;
    runs.set(start, { end, ruby: match[3]! });
  }
  const segments: RubySegment[] = [];
  for (let i = 0; i < chars.length; ) {
    const run = runs.get(i);
    if (run) {
      segments.push({ text: chars.slice(i, run.end + 1).join(""), ruby: run.ruby });
      i = run.end + 1;
    } else {
      const last = segments.at(-1);
      if (last && last.ruby === undefined) last.text += chars[i];
      else segments.push({ text: chars[i]! });
      i++;
    }
  }
  return segments;
}

const kanji = /[\p{Script=Han}々]/u;
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A word split into runs with the kana that read each kanji, from its reading and its characters' readings. The kana
 * in the word anchor the split: 食べる read たべる gives 食 た, then べる. A run of kanji splits per character when each
 * character's readings, voiced or doubled as `readingShapes` allows, spell the run's kana in order: 学校 がっこう gives
 * 学 がっ and 校 こう. A run that doesn't split, such as 梅雨 つゆ, keeps its kana whole. A word whose kana don't line up
 * with its reading has the reading over the whole word.
 */
export function alignFurigana(text: string, reading: string | undefined, characters: Record<string, string[]> = {}): RubySegment[] {
  if (!reading || reading === text) return [{ text }];
  const runs: { text: string; kanji: boolean }[] = [];
  for (const ch of text) {
    const isKanji = kanji.test(ch);
    const last = runs.at(-1);
    if (last && last.kanji === isKanji) last.text += ch;
    else runs.push({ text: ch, kanji: isKanji });
  }
  if (!runs.some((r) => r.kanji)) return [{ text, ruby: reading }];
  const pattern = new RegExp(`^${runs.map((r) => (r.kanji ? "(.+?)" : escapeRegExp(toHiragana(r.text)))).join("")}$`, "u");
  const match = pattern.exec(toHiragana(reading));
  if (!match) return [{ text, ruby: reading }];
  let group = 1;
  return runs.flatMap((run): RubySegment[] => (run.kanji ? splitRun(run.text, match[group++]!, characters) : [{ text: run.text }]));
}

// A run of kanji over its kana: per character when their readings spell the kana in order, else whole.
function splitRun(run: string, kana: string, characters: Record<string, string[]>): RubySegment[] {
  const chars = [...run];
  if (chars.length === 1) return [{ text: run, ruby: kana }];
  const shapes = chars.map((ch, i) => (characters[ch === "々" && i > 0 ? chars[i - 1]! : ch] ?? []).flatMap(readingShapes));
  const split = (i: number, rest: string): string[] | undefined => {
    if (i === chars.length) return rest === "" ? [] : undefined;
    for (const shape of shapes[i]!.toSorted((a, b) => b.length - a.length)) {
      if (!rest.startsWith(shape)) continue;
      const tail = split(i + 1, rest.slice(shape.length));
      if (tail) return [shape, ...tail];
    }
    return undefined;
  };
  const parts = split(0, kana);
  return parts ? chars.map((ch, i) => ({ text: ch, ruby: parts[i]! })) : [{ text: run, ruby: kana }];
}

// How wide a character sets, in ems of its text: half for Latin letters, digits and half-width kana, else whole.
const charWidth = (c: string) => {
  const code = c.codePointAt(0)!;
  return code < 0x2e80 || (code >= 0xff61 && code <= 0xff9f) ? 0.5 : 1;
};
const widthOf = (text: string) => [...text].reduce((sum, c) => sum + charWidth(c), 0);

/**
 * A run with its furigana placed. `shift` moves the furigana off the run's centre, in ems of the text, where a group's
 * readings are laid end to end. `space` is the room kept before and after the run, in ems of the text, for the part of
 * a group's readings the neighbour on that side couldn't take. `packed` marks a run whose group's readings were laid end
 * to end.
 */
export interface FittedSegment extends RubySegment {
  shift?: number;
  space?: [number, number];
  packed?: true;
}

/**
 * A word's runs with furigana wider than their kanji placed as print places them, so the kanji keep their spacing. Runs
 * with furigana side by side are a group, as in jukugo ruby: their readings are laid end to end, centred over the
 * group's kanji, so 来週 らいしゅう sits centred over 来週 with らい over 来 and しゅう over 週. Readings wider than their
 * group overhang each character beside it that has no furigana, such as kana and punctuation, by half the excess, up to
 * one kana of the furigana or half the character, whichever is less, so a kana between two groups can take both. The
 * edge of a word with nothing beside it takes none, and what a side can't take is space on that side, so the readings
 * stay centred. `before` and `after` are the characters next to the word in its sentence, when they have no furigana;
 * `scale` is the furigana's size against the text.
 */
export function fitFurigana(segments: RubySegment[], scale: number, before?: string, after?: string): FittedSegment[] {
  // How far a reading may overhang a neighbour with no furigana.
  const room = (neighbour: string | undefined) => (neighbour ? Math.min(scale, charWidth(neighbour) / 2) : 0);
  const fitted: FittedSegment[] = segments.map((s) => ({ ...s }));
  for (let a = 0; a < segments.length; ) {
    if (!segments[a]!.ruby) {
      a++;
      continue;
    }
    let b = a;
    while (b + 1 < segments.length && segments[b + 1]!.ruby) b++;
    const group = segments.slice(a, b + 1);
    const widths = group.map((s) => widthOf(s.text));
    const readings = group.map((s) => widthOf(s.ruby!) * scale);
    // A group whose every reading fits over its own kanji keeps each centred there.
    if (readings.some((r, i) => r > widths[i]! + 0.01)) {
      const base = widths.reduce((sum, w) => sum + w, 0);
      const read = readings.reduce((sum, r) => sum + r, 0);
      const over = Math.max(0, read - base);
      const left = room(a === 0 ? before : [...segments[a - 1]!.text].at(-1));
      const right = room(b === segments.length - 1 ? after : [...segments[b + 1]!.text][0]);
      const spaceBefore = over / 2 - Math.min(left, over / 2);
      const spaceAfter = over / 2 - Math.min(right, over / 2);
      // From the group's first kanji: where each reading starts, and where its kanji's centre is.
      let at = (base - read) / 2;
      let kanji = 0;
      group.forEach((_, i) => {
        fitted[a + i]!.packed = true;
        const shift = at + readings[i]! / 2 - (kanji + widths[i]! / 2);
        if (Math.abs(shift) > 0.01) fitted[a + i]!.shift = shift;
        at += readings[i]!;
        kanji += widths[i]!;
      });
      if (spaceBefore > 0.01) fitted[a]!.space = [spaceBefore, 0];
      if (spaceAfter > 0.01) fitted[b]!.space = [fitted[b]!.space?.[0] ?? 0, spaceAfter];
    }
    a = b + 1;
  }
  return fitted;
}

/**
 * A token in its sentence: its runs with their furigana placed, and whether a line may break before it. A sentence
 * keeps its characters together (`break-keep`), so a line breaks only where a token asks.
 */
export interface SentenceRun {
  segments: FittedSegment[];
  placed: true;
  wrapBefore?: true;
}

// Characters a line never ends with: opening brackets.
const opening = /[「『（(［[【〈《〔｛{〘〖“‘〝]$/u;
// Characters a line never starts with: closing brackets and punctuation, small kana, the long vowel mark and
// iteration marks, as Japanese line breaking (kinsoku) keeps them on the line before.
const closing = /^[」』）)］\]】〉》〕｝}〙〗”’〟、。，．,.・：:；;？?！!…‥ーぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ々ゝゞヽヾ〜～]/u;

/**
 * A sentence's tokens split into runs with the kana that read each kanji, as `alignFurigana` splits them, with their
 * furigana placed over the whole sentence, as `fitFurigana` places a word's: kanji with furigana side by side are one
 * group though two tokens hold them, as 私 and 達 in 私達. A token may start a line unless an opening bracket comes
 * before it, it starts with a character a line never starts with, or a group whose readings were laid end to end
 * touches the break: its readings sit on one line and may overhang the characters beside it. The sentence keeps its characters together, so a line breaks only where
 * `wrapBefore` asks, with no character added to the text: Safari would break inside a group on its own, and Chrome
 * wouldn't break before a ruby. `scale` is the furigana's size against the text.
 */
export function sentenceRuns(tokens: { text: string; reading?: string }[], characters: Record<string, string[]> = {}, scale: number = rubySizes.lg.scale): SentenceRun[] {
  const segments = tokens.map((t) => alignFurigana(t.text, t.reading, characters));
  const flat = segments.flat();
  const fitted = fitFurigana(flat, scale);
  // The places between runs a group's readings overhang: either edge of a group whose readings are wider than its kanji.
  const overhangs = new Set<number>();
  for (let a = 0; a < flat.length; ) {
    let b = a;
    if (flat[a]!.ruby) while (b + 1 < flat.length && flat[b + 1]!.ruby) b++;
    const group = flat.slice(a, b + 1);
    const over = group.reduce((sum, s) => sum + (s.ruby ? widthOf(s.ruby) * scale - widthOf(s.text) : 0), 0);
    if (fitted[a]!.packed && over > 0.01) overhangs.add(a).add(b + 1);
    a = b + 1;
  }
  let at = 0;
  return segments.map((own, i) => {
    const placed = fitted.slice(at, (at += own.length));
    // No line breaks inside a group whose readings were laid end to end, nor where its readings overhang a neighbour.
    const held = (end: number) => Boolean(fitted[end - 1]?.packed && fitted[end]?.packed) || overhangs.has(end);
    const wrapBefore = i > 0 && own.length > 0 && !opening.test(tokens[i - 1]!.text) && !closing.test(tokens[i]!.text) && !held(at - own.length);
    return { segments: placed, placed: true as const, ...(wrapBefore && { wrapBefore: true as const }) };
  });
}

/**
 * How wide a run of a row's word may be, in ems of its text, before a line may break inside it. The narrowest column a
 * row's word is set in holds a little under six characters: a grammar point's words beside its well, in two columns.
 */
export const breakOver = 5;

/**
 * A run of a word that may break across lines. A line may break before a run with `wrapBefore`, and never before one
 * with `glued`, which stays on the line of the run before it. A run with `loose` may break inside: its reading sits
 * over its first line.
 */
export interface WrappingSegment extends FittedSegment {
  wrapBefore?: true;
  glued?: true;
  loose?: true;
}

/**
 * A row's word with its furigana placed as `fitFurigana` places them, and the places a line may break when the word is
 * wider than its column. A row's word is alone on its line, so it breaks where a sentence's word never does: between any
 * two runs, but not inside a group whose readings were laid end to end, where its readings overhang the kana beside
 * it, before a character a line never starts with or after an opening bracket. Kana with no furigana break between any
 * two characters, as the browser breaks them: the one a reading overhangs is a run of its own, glued to the group. A
 * group wider than `breakOver` isn't laid end to end: each run keeps its own reading centred over it, with room on both
 * sides for a reading wider than its kanji, so a line breaks between any two of its runs. So are the groups of a run
 * of the word that kana glued to two groups would make wider than `breakOver`. One run wider than `breakOver`, a
 * reading no character's readings split, breaks inside.
 */
export function fitWrapping(segments: RubySegment[], scale: number, loosened: ReadonlySet<number> = new Set()): WrappingSegment[] {
  const fitted: WrappingSegment[] = fitFurigana(segments, scale);
  // The runs of a group too wide to keep on one line, and the places a group's readings overhang, each by the run after it.
  const apart = new Set<number>();
  const overhung = new Set<number>();
  for (let a = 0; a < segments.length; ) {
    let b = a;
    if (segments[a]!.ruby) while (b + 1 < segments.length && segments[b + 1]!.ruby) b++;
    const group = segments.slice(a, b + 1);
    const base = (runs: RubySegment[]) => runs.reduce((sum, s) => sum + widthOf(s.text), 0);
    const read = (runs: RubySegment[]) => runs.reduce((sum, s) => sum + widthOf(s.ruby!) * scale, 0);
    // A group is as wide as its kanji or its readings, whichever is wider: the readings' excess is room the word keeps.
    if (segments[a]!.ruby && (Math.max(base(group), read(group)) > breakOver || loosened.has(a))) {
      for (let i = a; i <= b; i++) {
        apart.add(i);
        const run = [segments[i]!];
        // A run that breaks inside keeps no room beside it: its reading wraps within its width.
        fitted[i] = Math.max(base(run), read(run)) > breakOver ? { ...segments[i]!, loose: true } : fitFurigana(run, scale)[0]!;
      }
    } else if (segments[a]!.ruby && fitted[a]!.packed && read(group) - base(group) > 0.01) {
      overhung.add(a).add(b + 1);
    }
    a = b + 1;
  }
  const runs: WrappingSegment[] = [];
  // The group each run with furigana is of, by its first run.
  const groups: (number | undefined)[] = [];
  let group = 0;
  fitted.forEach((s, i) => {
    if (s.ruby) {
      if (!fitted[i - 1]?.ruby) group = i;
      const glued = i > 0 && (overhung.has(i) || Boolean(fitted[i - 1]!.packed && s.packed && !apart.has(i)));
      groups[runs.length] = group;
      runs.push({ ...s, ...(glued && { glued: true as const }) });
      return;
    }
    const chars = [...s.text];
    const head = i > 0 && overhung.has(i) ? chars.shift() : undefined;
    const tail = overhung.has(i + 1) && i + 1 < fitted.length ? chars.pop() : undefined;
    if (head) runs.push({ text: head, glued: true });
    if (chars.length > 0) runs.push({ text: chars.join("") });
    if (tail) runs.push({ text: tail });
  });
  for (let i = 1; i < runs.length; i++) {
    const [before, run] = [runs[i - 1]!, runs[i]!];
    if (run.glued) continue;
    if (!opening.test(before.text) && !closing.test(run.text)) run.wrapBefore = true;
    // 々 after its kanji, each under its own reading.
    else if (before.ruby && run.ruby) run.glued = true;
  }
  // The runs glued together stay on one line: the groups of one wider than `breakOver` are fitted run by run instead.
  const wide = new Set<number>();
  for (let a = 0; a < runs.length; ) {
    let b = a;
    while (runs[b + 1]?.glued) b++;
    const glued = runs.slice(a, b + 1);
    const base = glued.reduce((sum, s) => sum + widthOf(s.text) + (s.space?.[0] ?? 0) + (s.space?.[1] ?? 0), 0);
    const read = glued.reduce((sum, s) => sum + (s.ruby ? widthOf(s.ruby) * scale : 0), 0);
    if (b > a && Math.max(base, read) > breakOver) for (let i = a; i <= b; i++) if (groups[i] !== undefined && !apart.has(groups[i]!)) wide.add(groups[i]!);
    a = b + 1;
  }
  return wide.size > 0 ? fitWrapping(segments, scale, new Set([...loosened, ...wide])) : runs;
}

// `inherit` takes the size of the text around it: a word inside a sentence.
export const furiganaSizes = { inherit: "", sm: "text-lg", md: "text-2xl", lg: "text-5xl", xl: "text-7xl" } as const;

/**
 * A word with furigana over each of its kanji. With no `furigana`, the reading sits over the whole word, and with no
 * reading, or one the same as the word, there is none. A reading wider than its kanji overhangs the kana beside them,
 * as `fitFurigana` places it, and the word never breaks across lines: a sentence breaks between its words. With `wrap`,
 * a word alone in a row breaks where `fitWrapping` lets it when it's wider than its column.
 */
export function Furigana({
  text,
  reading,
  furigana,
  segments: given,
  placed = false,
  before,
  after,
  wrapBefore = false,
  wrap = false,
  links = [],
  marks = [],
  lang = "ja",
  size = "lg",
  ruby = "sm",
  className,
}: {
  text: string;
  reading?: string;
  /** JmdictFurigana's notation for `text` read as `reading`. */
  furigana?: string;
  /** The word already split into runs, as `alignFurigana` or `rubySegments` gives it. */
  segments?: RubySegment[];
  /** `segments` have their furigana placed already, as `sentenceRuns` places a sentence's. */
  placed?: boolean;
  /** The characters beside the word in its sentence, when they have no furigana: a wide reading may overhang them. */
  before?: string;
  after?: string;
  /** A line may break before the word, in a sentence that keeps its characters together. */
  wrapBefore?: boolean;
  /** The word may break across lines: a row's word, alone in its column. */
  wrap?: boolean;
  /** Characters linked to their pages, each where it stands in the word. */
  links?: readonly string[];
  /** Characters marked, each where it stands in the word: the character a list's page is about. */
  marks?: readonly string[];
  lang?: string;
  size?: keyof typeof furiganaSizes;
  /** The furigana's size against the text: `lg` for a word set at reading size, inside a sentence. */
  ruby?: keyof typeof rubySizes;
  className?: string;
}) {
  const linked = new Set(links);
  const marked = new Set(marks);
  // A run's text with each linked character a link to its page, and each marked one in a mark.
  const textOf = (run: string): ReactNode =>
    linked.size === 0 && marked.size === 0
      ? run
      : [...run].map((c, i) =>
          linked.has(c) ? (
            <a key={i} href={characterPath(c)} lang={lang} className="hover:text-muted-foreground">
              {c}
            </a>
          ) : marked.has(c) ? (
            <mark key={i} lang={lang} className={markClasses}>
              {c}
            </mark>
          ) : (
            c
          ),
        );
  const segments: RubySegment[] = given ?? (furigana ? rubySegments(text, furigana) : [{ text, ruby: reading && reading !== text ? reading : undefined }]);
  const fitted: WrappingSegment[] = placed ? segments : wrap ? fitWrapping(segments, rubySizes[ruby].scale) : fitFurigana(segments, rubySizes[ruby].scale, before, after);
  const run = (s: WrappingSegment, i: number) =>
    s.ruby ? (
      <Ruby key={i} text={textOf(s.text)} segment={s} lang={lang} size={ruby} />
    ) : (
      <span key={i} lang={lang}>
        {textOf(s.text)}
      </span>
    );
  // The runs no line breaks between, together (`glued`).
  const held: number[][] = [];
  fitted.forEach((s, i) => {
    if (i > 0 && s.glued) held.at(-1)!.push(i);
    else held.push([i]);
  });
  return (
    <>
      {/* Outside the word, which doesn't wrap, so the break counts. */}
      {wrapBefore && <wbr />}
      {/* A word with furigana keeps room for them; a word with none sets as its text does. A word that wraps keeps the
          characters a line never starts with off a line's start (`line-break: strict`). */}
      <span
        lang={lang}
        className={cn("font-medium", wrap ? "[line-break:strict]" : "whitespace-nowrap", furiganaSizes[size], className)}
        style={fitted.some((s) => s.ruby) ? { lineHeight: furiganaLeading } : undefined}
      >
        {wrap
          ? held.map((runs) => (
              <Fragment key={runs[0]}>
                {/* Chrome doesn't break before a ruby on its own, and Safari would break inside a group. */}
                {fitted[runs[0]!]!.wrapBefore && <wbr />}
                {runs.length > 1 ? <span className="whitespace-nowrap">{runs.map((i) => run(fitted[i]!, i))}</span> : run(fitted[runs[0]!]!, runs[0]!)}
              </Fragment>
            ))
          : fitted.map(run)}
      </span>
    </>
  );
}

// Furigana against its text: a large headword reads small kana; a sentence at reading size needs larger ones.
export const rubySizes = { sm: { className: "text-[0.38em]", scale: 0.38 }, lg: { className: "text-[0.5em]", scale: 0.5 } } as const;

// Where the furigana sit, in ems of the text. Noto Sans JP's ascent, 1.16 em, rises 0.28 em over a kanji's top, at
// 0.88 em, and its content box, which an inline box takes, is 1.448 em tall. The furigana stand `furiganaGap` over the
// kanji's top.
const glyphTop = 0.28;
const contentHeight = 1.448;
const furiganaGap = 0.06;

/**
 * The line height of every text with furigana, set once: a sentence's lines and a word's. A line holds its kanji, the
 * furigana over them and, under the line before, a band's or the outline's underline, 5 px under the text. Furigana
 * take no room of their own, so a line with none is as tall as one with them.
 */
export const furiganaLeading = 1.9;

/**
 * The style of a block of text with furigana: `furiganaLeading`, and room over the first line for furigana taller than
 * its half of the leading. It sets padding, so the element is a block or an inline block.
 */
export function furiganaLines(ruby: keyof typeof rubySizes = "lg"): CSSProperties {
  const above = glyphTop + (furiganaLeading - contentHeight) / 2;
  const over = rubySizes[ruby].scale + furiganaGap - above;
  return { lineHeight: furiganaLeading, ...(over > 0 && { paddingTop: `${over.toFixed(3)}em` }) };
}

function Ruby({ text, segment, lang, size }: { text: ReactNode; segment: WrappingSegment; lang: string; size: keyof typeof rubySizes }) {
  const { scale, className } = rubySizes[size];
  const [before, after] = segment.space ?? [0, 0];
  // A run that breaks inside is a block in its line, as wide as the line at most, so its characters wrap within it and
  // its reading has a box to sit over: an inline box split over two lines gives it none. The block's top is its first
  // line's, half the leading over the characters' box, where an inline box's top is the characters' own. Its reading
  // wraps within the block's width too, upwards.
  const loose = segment.loose;
  const top = loose ? glyphTop + (furiganaLeading - contentHeight) / 2 : glyphTop;
  return (
    // The furigana are placed from the ruby's own box, not by the browser's ruby layout: Safari stacks them on the
    // font's ascent, 0.28 em over the kanji, and Chrome on the em box, into the kanji's tops. Safari keeps an `rt` in
    // place whatever its `position`, so a box inside it is placed instead. Out of the flow, they take no width, so a
    // reading wider than its kanji overhangs its neighbours instead of pushing the kanji apart, and no height, so
    // `furiganaLeading` holds them. The furigana and the parentheses are left out of a selection, so copied text is the
    // text alone. A run and its reading never break across lines, though the word around them may: a reading no
    // character's readings split sits on one line over its whole run. Their box is as wide as the reading or the kanji, whichever is wider, so
    // a highlight on it covers the whole reading; a reading laid end to end with its group's is as wide as itself, so
    // its highlight stays off its neighbours' readings. `space` keeps room on each side for what that side's neighbour
    // doesn't take, and `shift` moves the furigana to their place in their group's readings, in the furigana's ems.
    <ruby
      className={cn("relative [&>rp]:select-none", loose ? "inline-block max-w-full" : "whitespace-nowrap")}
      style={loose ? { lineHeight: furiganaLeading } : before || after ? { marginInlineStart: `${before}em`, marginInlineEnd: `${after}em` } : undefined}
    >
      {text}
      <rp>(</rp>
      <rt className={cn(className, "font-normal select-none")}>
        <span
          lang={lang}
          className={cn("absolute left-1/2 text-center leading-none", loose ? "w-full" : "whitespace-nowrap", !segment.packed && "min-w-full")}
          style={{
            bottom: `calc(100% - ${top / scale}em)`,
            paddingBottom: `${furiganaGap / scale}em`,
            translate: segment.shift ? `calc(-50% + ${segment.shift / scale}em)` : "-50%",
          }}
        >
          {segment.ruby}
        </span>
      </rt>
      <rp>)</rp>
    </ruby>
  );
}

/** A character a word is written with: what it means and where its page is. */
export interface CharacterGloss {
  meaning?: string;
  href?: string;
}

/**
 * A word as columns, one per run: the furigana over each kanji and the kanji large, linked to its page. What a kanji
 * means shows on hover or focus of it, so the word keeps its width. Kana runs stand alone. The word and its reading
 * read in one line. `tone`, a role's colour class (`standingClass` in `roles.tsx`), sets all of it in that colour;
 * without it the kana runs are muted. The furigana take their kanji's colour.
 */
export function Interlinear({
  segments,
  characters = {},
  lang = "ja",
  tone,
  className,
}: {
  /** The word split into runs, as `alignFurigana` or `rubySegments` gives it. */
  segments: RubySegment[];
  /** By character: what it means and where its page is. */
  characters?: Record<string, CharacterGloss>;
  lang?: string;
  tone?: string;
  className?: string;
}) {
  const quiet = tone ? undefined : "text-muted-foreground";
  return (
    <span lang={lang} className={cn("flex flex-wrap items-end gap-x-1 gap-y-4", tone, className)}>
      {segments.map((s, i) => (
        <span key={i} className="flex flex-col items-center gap-1">
          <span lang={lang} className="min-h-6 text-lg">
            {s.ruby}
          </span>
          {s.ruby ? (
            // A run wider than the header's column wraps under its reading rather than overflow it.
            <span className="flex flex-wrap justify-center">
              {[...s.text].map((c, j) => (
                <CharacterWithMeaning key={j} text={c} gloss={characters[c]} lang={lang} first={i === 0 && j === 0} />
              ))}
            </span>
          ) : (
            <span lang={lang} className={cn("text-7xl leading-none font-medium", quiet)}>
              {s.text}
            </span>
          )}
        </span>
      ))}
    </span>
  );
}

function CharacterWithMeaning({ text, gloss, lang, first }: { text: string; gloss?: CharacterGloss; lang: string; first: boolean }) {
  const id = useId();
  const Char = gloss?.href ? "a" : "span";
  const char = (
    <Char
      href={gloss?.href}
      lang={lang}
      aria-describedby={gloss?.meaning ? id : undefined}
      className={cn("text-7xl leading-none font-medium", gloss?.href && "rounded-sm hover:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring")}
    >
      {text}
    </Char>
  );
  if (!gloss?.meaning) return char;
  return (
    <Tooltip>
      {char}
      {/* The word's first character starts at the page's edge, so its meaning starts there too. */}
      <TooltipContent id={id} side="bottom" align={first ? "start" : "center"} lang="en">
        {gloss.meaning}
      </TooltipContent>
    </Tooltip>
  );
}
