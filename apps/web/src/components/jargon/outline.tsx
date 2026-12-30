// A sentence and its words and grammar points as an outline, after regex101, which explains a pattern as
// a tree and marks a part of the pattern when its row is pointed at. The sentence is set once, with no marks at rest
// but a less common word's band. Its words and grammar points are a tree under it, each nested in the one that holds
// it. Pointing at, tapping or tabbing to a row draws that row's underline on the sentence, over the tokens it covers;
// pointing at a token draws its own word's and marks the rows of every node over it. The sentence has room for one
// underline, and drawing it moves nothing. No script: a style built for the sentence's keys does it with `:has()`.
// An outline of more than four rows starts narrowed to a part of the sentence (`outlineFocus` in `narrow.ts`), its
// tokens marked. The outline's controller narrows it to the tokens a reader selects in the sentence
// instead, the whole sentence for the whole outline.
import { entryPath, grammarPath, type SentenceGrammar, type SentenceToken, type SentenceWord } from "../../api.ts";
import { cn } from "../../lib/utils.ts";
import { Fragment, useId, type ReactNode } from "react";
import { LevelDots } from "./frequency.tsx";
import { japaneseNumbers } from "./japanese-numbers.ts";
import { outlineFocus, touches } from "./narrow.ts";
import { alignFurigana, Furigana, furiganaLines, sentenceRuns, type SentenceRun } from "./furigana.tsx";
import { RoleKey, bandClasses, bandOf, roleClasses, tagRole, wordRole, type Role } from "./roles.tsx";
import {
  banded,
  linkKeys,
  pointKey,
  sentenceChunks,
  sentenceKey,
  sentenceLinkStyle,
  tokenInflection,
  tokenKeys,
  tokenRole,
  wordKey,
  type Chunk,
} from "./sentence.tsx";

/** A word or grammar point as a node over the sentence: what it is, where it links, and each stretch it covers. */
export interface SpanNode {
  /** The key the sentence and its parts are linked by: `w` or `g` and its index. */
  key: string;
  kind: "word" | "grammar";
  role: Role;
  text: string;
  reading?: string;
  /** A word's gloss in the sentence, or a grammar point's summary. */
  gloss?: string;
  /** The gloss lists a word's senses, none chosen for the sentence: it's cut to one line. */
  open?: boolean;
  /** The usage notes of the word's sense in the sentence. */
  notes?: string[];
  href: string;
  rating?: number;
  /**
   * A word its dictionary calls a particle, an auxiliary or a copula, whatever its token's tag, as なさい, ます and だ,
   * or whose token's tag calls it an auxiliary's stem, as みたい and よう.
   */
  functional?: boolean;
}

/** One stretch of the sentence a node covers: its first and last token, and the tokens in it that spell the node. */
export interface Span<Node = SpanNode | { kind: "unmatched"; key: string; role: "other"; text: string }> {
  node: Node;
  start: number;
  end: number;
  positions: number[];
  /** The decimal value of a whole number spelled by this span. */
  value?: string;
}

// UniDic's tag for an auxiliary's stem, which it files under another kind: みたい and よう under 形状詞.
const auxiliaryStem = /-助動詞語幹(?:-|$)/;

// A pattern with a ～ inside it, such as まだ～ていません, is one use split around other words; one with none, or only a
// leading ～, is spelled in one piece, so tokens apart are uses apart: は at 3 and at 11 is は twice.
const splitPattern = /.～/;

/** Positions in order as runs of adjacent ones: 1, 2, 5 as 1–2 and 5. */
function runsOf(positions: number[]): number[][] {
  const runs: number[][] = [];
  for (const p of positions) {
    const last = runs.at(-1);
    if (last && last.at(-1) === p - 1) last.push(p);
    else runs.push([p]);
  }
  return runs;
}

/**
 * A sentence's words and grammar points as spans over its tokens, one for each use: a word's runs as they are, a
 * split pattern's pieces as one span from its first token to its last, and any other pattern's runs of adjacent
 * tokens each as its own. In order of the sentence: the first first, a longer span before one it holds, a grammar point
 * before a word of the same stretch. A word's role is its colour in the sentence: its token's part of speech there
 * (`tokens`) when one token spells it, else its dictionary's.
 */
export function sentenceSpans(words: SentenceWord[], grammar: SentenceGrammar[], tokens: SentenceToken[] = [], lang = "ja"): Span<SpanNode>[] {
  const spans: Span<SpanNode>[] = [];
  words.forEach((w, i) => {
    const own = w.runs.find((r) => r.length === 1);
    const node: SpanNode = {
      key: wordKey(i),
      kind: "word",
      role: own ? tagRole(tokens[own.position]?.pos, w.pos, lang) : wordRole(w.pos, lang),
      text: w.headword,
      ...(w.reading !== undefined && { reading: w.reading }),
      ...(w.gloss !== undefined ? { gloss: w.gloss } : w.glosses?.length ? { gloss: senseList(w), open: true } : {}),
      ...(w.notes !== undefined && { notes: w.notes }),
      href: entryPath(w),
      rating: w.rating,
      ...((wordRole(w.pos, lang) === "particle" || (lang === "ja" && own !== undefined && auxiliaryStem.test(tokens[own.position]?.pos ?? ""))) && { functional: true }),
    };
    for (const r of w.runs) {
      const positions = Array.from({ length: r.length }, (_, j) => r.position + j);
      spans.push({ node, start: r.position, end: r.position + r.length - 1, positions });
    }
  });
  grammar.forEach((g, i) => {
    const node: SpanNode = {
      key: pointKey(i),
      kind: "grammar",
      role: "grammar",
      text: g.pattern,
      ...(g.summary !== undefined && { gloss: g.summary }),
      href: grammarPath(g),
      ...(g.rating !== undefined && { rating: g.rating }),
    };
    const pieces = splitPattern.test(g.pattern) && g.positions.length > 0 ? [g.positions] : runsOf(g.positions);
    for (const positions of pieces) spans.push({ node, start: positions[0]!, end: positions.at(-1)!, positions });
  });
  const kindOrder = (s: Span) => (s.node.kind === "grammar" ? 0 : 1);
  return spans.toSorted((a, b) => a.start - b.start || b.end - a.end || kindOrder(a) - kindOrder(b));
}

/**
 * A word with more than one sense and none chosen for this sentence, as its row shows it: how many senses, then each
 * one's first gloss, so the row names no one sense as the word's here. "6 senses: indicates possessive · …".
 */
export function senseList(w: SentenceWord): string {
  return `${w.senses ?? w.glosses?.length ?? 0} senses: ${(w.glosses ?? []).join(" · ")}`;
}

/** A word that a grammar point covering its tokens stands for: one of no content kind, or a particle or auxiliary by its dictionary. */
const folded = (sp: Span) => sp.node.kind === "word" && (sp.node.functional === true || !contentRoles.has(sp.node.role));
const contentRoles = new Set<Role>(["noun", "verb", "adjective", "adverb"]);

const samePositions = (a: Span, b: Span) => a.positions.length === b.positions.length && a.positions.every((p, i) => p === b.positions[i]);

/**
 * The spans an outline has a row for, from spans in sentence order. A word that a grammar point covers token for token
 * nests under the point's row when it's a content word, a noun, verb, adjective or adverb, as 楽しい under 楽しく's
 * continuative. A particle or auxiliary there is the point's own form, and has no row: the point's says what those
 * tokens do, and the word's would say it again, as は under は, ます under ～ましょう or なさい under ～なさい.
 */
function foldSentenceSpans(spans: Span[]): Span[] {
  const points = spans.filter((sp) => sp.node.kind === "grammar");
  return spans.filter((sp) => !folded(sp) || !points.some((g) => samePositions(g, sp)));
}

/** Add rows for whole numbers, leading-point decimals and uncovered tokens other than punctuation or whitespace. */
function sentenceRows(spans: Span[], tokens: SentenceToken[], lang: string): Span[] {
  const rows = foldSentenceSpans(spans);
  const covered = new Set(rows.flatMap((sp) => sp.positions));
  const unmatched: Span[] = [];
  if (lang === "ja") {
    const words = spans.filter((sp) => sp.node.kind === "word");
    for (const { start, end, value } of japaneseNumbers(tokens)) {
      const text = tokens.slice(start, end + 1).map((token) => token.text).join("");
      if (value !== undefined) {
        const counter = tokens[end + 1]?.pos?.includes("助数詞");
        const ordinal = tokens[end + 1]?.text === "番" && tokens[end + 2]?.text === "目";
        const counterEnd = ordinal ? end + 2 : counter ? end + 1 : end;
        // A number can sit inside a linked counter expression. Keep other compounds and idioms whole, as 二度と.
        const blocksNumber = words.some((sp) => {
          if (sp.start > end || sp.end < start) return false;
          if (sp.start < start) return true;
          if (sp.end <= end) return false;
          return sp.end > counterEnd || (sp.node.role === "adverb" && !/^[0-9０-９]+$/u.test(text));
        });
        if (blocksNumber) continue;
        // An exact grammar row already stands for a word the grammar point covers token for token.
        const exact = rows.findIndex((sp) => sp.start === start && sp.end === end);
        if (exact >= 0) {
          rows[exact] = { ...rows[exact]!, value };
          continue;
        }
      } else if (rows.some((sp) => sp.start <= start && sp.end >= end && sp.positions.length === sp.end - sp.start + 1
        && (sp.node.kind === "word" ? sp.node.text === spanText(sp, tokens) : sp.start === start && sp.end === end))) {
        // A linked row that already shows the whole decimal supplies its spelling.
        continue;
      }
      const positions = Array.from({ length: end - start + 1 }, (_, i) => start + i);
      unmatched.push({ node: { kind: "unmatched", key: `u${start}`, role: "other", text }, start, end, positions, ...(value !== undefined && { value }) });
      for (const position of positions) covered.add(position);
    }
  }
  tokens.forEach((token, position) => {
    // Percent signs and other symbols can be Unicode punctuation but carry meaning in a sentence.
    const punctuation = /^[\p{P}\s]*$/u.test(token.text) && !/[%％‰‱&＆@＠#＃※]/u.test(token.text);
    if (covered.has(position) || punctuation) return;
    unmatched.push({
      node: { kind: "unmatched", key: `u${position}`, role: "other", text: token.text },
      start: position,
      end: position,
      positions: [position],
    });
  });
  return [...rows, ...unmatched].sort((a, b) => a.start - b.start || b.end - a.end);
}

/** A span and the spans it holds. `crosses` names a span it overlaps without holding or being held by it. */
export interface SpanTree {
  span: Span;
  children: SpanTree[];
  crosses?: Span;
}

/**
 * Spans as a tree, as a regex explainer nests a group's tokens under it: a span holds every later span that lies
 * within it. A span that overlaps one without lying inside it, such as して over し and て with ～ている over て and い,
 * goes beside it, under the nearest span that holds both, and names the span it crosses.
 */
export function spanForest(spans: Span[]): SpanTree[] {
  const roots: SpanTree[] = [];
  const stack: SpanTree[] = [];
  for (const span of spans) {
    while (stack.length > 0 && stack.at(-1)!.span.end < span.start) stack.pop();
    let parent = stack.length - 1;
    while (parent >= 0 && stack[parent]!.span.end < span.end) parent--;
    const crossed = stack[parent + 1]?.span;
    const tree: SpanTree = { span, children: [], ...(crossed && { crosses: crossed }) };
    (parent >= 0 ? stack[parent]!.children : roots).push(tree);
    stack.length = parent + 1;
    stack.push(tree);
  }
  return roots;
}

/** The text of a span as the sentence spells it: its own tokens, with ～ where other words come between its pieces. */
export function spanText(span: Span, tokens: SentenceToken[]): string {
  return runsOf(span.positions)
    .map((run) => run.map((p) => tokens[p]?.text ?? "").join(""))
    .join("～");
}

// A role's colour as a border and as a value, beside `roleClasses`, which sets it as text.
export const borderClasses: Record<Role, string> = {
  noun: "border-role-noun",
  verb: "border-role-verb",
  adjective: "border-role-adjective",
  adverb: "border-role-adverb",
  determiner: "border-role-determiner",
  particle: "border-role-particle",
  grammar: "border-role-grammar",
  word: "border-foreground",
  other: "border-muted-foreground",
};

const roleVars: Record<Role, string> = {
  noun: "var(--role-noun)",
  verb: "var(--role-verb)",
  adjective: "var(--role-adjective)",
  adverb: "var(--role-adverb)",
  determiner: "var(--role-determiner)",
  particle: "var(--role-particle)",
  grammar: "var(--role-grammar)",
  word: "var(--foreground)",
  other: "var(--muted-foreground)",
};

/**
 * The node a chunk underlines when it's pointed at, tapped or tabbed to: the chunk's own word, or, for a chunk no word
 * spells, such as a particle only a grammar point links, the shortest node over it.
 */
export function chunkUnderline(chunk: Chunk, words: SentenceWord[], spans: Span[]): string | undefined {
  if (chunk.word) return wordKey(words.indexOf(chunk.word));
  const end = chunk.start + chunk.tokens.length - 1;
  const over = spans.filter((sp) => sp.start <= end && sp.end >= chunk.start);
  return over.toSorted((a, b) => a.end - a.start - (b.end - b.start))[0]?.node.key;
}

/**
 * The style that draws one node's underline on the sentence: the bottom border of each of its tokens' wrappers, in
 * its role's colour, while its row is pointed at or focused, or while a chunk that underlines it is. Focus wins over
 * pointing, as it does for the rows. At rest every border is clear, and a less common word's band shows instead.
 */
function underlineStyle(scope: string, spans: Span[], words: number, grammar: number, mark?: string): string {
  const s = `[data-study="${scope}"]`;
  const rules = [
    `${s} [data-bar]{padding-bottom:${underlineGap}px;border-bottom:${underlineWidth}px solid transparent}`,
    `${s} [data-bar][data-gap]{border-bottom-style:dashed}`,
  ];
  const roles = new Map(spans.map((sp) => [sp.node.key, sp.node.role]));
  for (const k of linkKeys(words, grammar)) {
    const role = roles.get(k);
    if (!role) continue;
    const sources = [
      `${s}:has([data-u=${k}]:focus)`,
      `${s}:has([data-row=${k}]:focus-within)`,
      `${s}:not(:has(:focus)):has([data-u=${k}]:hover)`,
      `${s}:not(:has(:focus)):has([data-row=${k}]:hover)`,
      ...(k === mark ? [s] : []),
    ];
    rules.push(`${sources.map((from) => `${from} [data-bar=${k}]`).join(",")}{border-bottom-color:${roleVars[role]}}`);
  }
  // While a node's underline is drawn, a band's underline steps aside, so the sentence carries one line at a time.
  const drawn = [`${s}:has([data-u]:is(:hover,:focus))`, `${s}:has([data-row]:is(:hover,:focus-within))`, ...(mark ? [s] : [])];
  rules.push(`${drawn.map((from) => `${from} [data-band]`).join(",")}{text-decoration-color:transparent}`);
  return rules.join("\n");
}

/**
 * The style that draws a selection in the sentence as the page's marker. The browser's own paint fills each
 * line to its full height and leaves out the furigana, which can't be selected, so it reads as a block with holes in
 * it. Without script it takes the marker's colour. While the island finds a selection there, the browser's paint is
 * clear, and each token the selection takes is marked as a pointed-at token is: its text and its furigana as one shape,
 * in the marker's colour, with the text in its role's. Nothing else in the sentence is marked or underlined meanwhile.
 */
function selectionStyle(scope: string): string {
  const s = `[data-study="${scope}"]`;
  const on = `${s}[data-selected] [data-headline]`;
  return [
    `${s} :is(h1,[data-headline]) ::selection,${s} :is(h1,[data-headline])::selection{background-color:var(--mark)}`,
    `${on} ::selection,${on}::selection{background-color:transparent}`,
    `${on} [data-pos]{background:none !important}`,
    `${on} [data-pos] rt>span{background-color:transparent !important}`,
    `${on} [data-pos][data-picked]{background:var(--mark-text) !important;border-radius:var(--radius-sm)}`,
    `${on} [data-pos][data-picked] rt>span{background-color:var(--mark) !important;border-radius:var(--radius-sm) var(--radius-sm) 0 0}`,
    `${on} [data-bar]{border-bottom-color:transparent !important}`,
    `${on} [data-band]{text-decoration-line:none !important}`,
    // The part an outline starts narrowed to is marked the same way, with no selection: pointing still marks and underlines.
    `${s}[data-focused]:not([data-selected]) [data-pos][data-picked]{background:var(--mark-text);border-radius:var(--radius-sm)}`,
    `${s}[data-focused]:not([data-selected]) [data-pos][data-picked] rt>span{background-color:var(--mark);border-radius:var(--radius-sm) var(--radius-sm) 0 0}`,
  ].join("\n");
}

// The underline sits 2 px under the text, 3 px thick: room the sentence's leading has with furigana over the next line.
const underlineGap = 2;
const underlineWidth = 3;

/** A token in its role's colour, inside a wrapper per node over it, whose bottom border is that node's underline. */
function OutlinedToken({
  token,
  position,
  chunk,
  spans,
  words,
  grammar,
  run,
  lang,
  picked,
}: {
  token: SentenceToken;
  position: number;
  chunk: Chunk;
  spans: Span[];
  words: SentenceWord[];
  grammar: SentenceGrammar[];
  /** The token split into runs with its furigana, and the characters beside it they may overhang. */
  run: SentenceRun;
  lang: string;
  /** Marked as part of what the outline is narrowed to. */
  picked: boolean;
}) {
  const keys = tokenKeys(position, words, grammar);
  let inner: ReactNode = <Furigana text={token.text} {...run} lang={lang} size="inherit" ruby="lg" />;
  // The wrappers share one place under the text: only one node's underline is drawn at a time.
  for (const span of spans.filter((sp) => sp.start <= position && sp.end >= position)) {
    inner = (
      <span data-bar={span.node.key} data-gap={span.positions.includes(position) ? undefined : ""}>
        {inner}
      </span>
    );
  }
  return (
    // An inflected token names its form on hover, as its row does: なっ, なる before た.
    <span
      data-pos={position}
      data-picked={picked ? "" : undefined}
      data-role={tokenRole(position, chunk, grammar, lang)}
      data-band={chunk.word && banded(chunk, lang) ? bandOf(chunk.word.rating) : undefined}
      title={tokenInflection(token)}
      data-wt={keys.words.join(" ") || undefined}
      data-gt={keys.grammar.join(" ") || undefined}
      className={roleClasses[tokenRole(position, chunk, grammar, lang)]}
    >
      {inner}
    </span>
  );
}

/**
 * A sentence as print sets it, every token on one baseline in its role's colour, with furigana, and a word less common
 * than common underlined in its level's hue. Each token sits in a wrapper per node over it, whose bottom border is that
 * node's underline, drawn while the node is marked. A border on an inline wrapper takes no room, so drawing it moves
 * no text, and a span across a line break is drawn on both lines. The line breaks between any two tokens, inside a
 * word or grammar point too, and never inside one.
 */
export function OutlinedSentence({
  tokens,
  words,
  grammar,
  characters = {},
  scope,
  lang = "ja",
  linked = false,
  picked,
  className,
}: {
  tokens: SentenceToken[];
  words: SentenceWord[];
  grammar: SentenceGrammar[];
  characters?: Record<string, string[]>;
  scope: string;
  lang?: string;
  /** The tokens the outline starts narrowed to, marked. */
  picked?: ReadonlySet<number>;
  /** Each chunk is a link: to the grammar point whose colour it's in, or to its word. */
  linked?: boolean;
  className?: string;
}) {
  const spans = sentenceSpans(words, grammar, tokens, lang);
  const runs = sentenceRuns(tokens, characters);
  return (
    <span data-headline="" lang={lang} className={cn("inline-block text-4xl break-keep", className)} style={furiganaLines()}>
      {sentenceChunks(tokens, words, grammar).map((chunk) => {
        const text = chunk.tokens.map((token, i) => (
          <OutlinedToken
            key={i}
            token={token}
            position={chunk.start + i}
            chunk={chunk}
            spans={spans}
            words={words}
            grammar={grammar}
            run={runs[chunk.start + i]!}
            lang={lang}
            picked={picked?.has(chunk.start + i) ?? false}
          />
        ));
        // Every node over the chunk, a split pattern over its gap included: pointing at it marks all their rows.
        const over = [...new Set(spans.filter((sp) => sp.start < chunk.start + chunk.tokens.length && sp.end >= chunk.start).map((sp) => sp.node.key))];
        if (over.length === 0) return <span key={chunk.start}>{text}</span>;
        const chunkWords = over.filter((k) => k.startsWith("w"));
        const chunkGrammar = over.filter((k) => k.startsWith("g"));
        const band = chunk.word && banded(chunk, lang) ? bandClasses[bandOf(chunk.word.rating)] : "";
        // A linked chunk leads to what colours it: a grammar point that spells every token of it, or else its word.
        const point = linked ? chunk.grammar.find((g) => chunk.tokens.every((_, i) => g.positions.includes(chunk.start + i))) : undefined;
        const href = point ? grammarPath(point) : linked && chunk.word ? entryPath(chunk.word) : undefined;
        const Chunk = href ? "a" : "span";
        return (
          // Focusable so a tap or Tab draws its underline with no script; its rows describe it to a screen reader.
          <Chunk
            key={chunk.start}
            href={href}
            tabIndex={href ? undefined : 0}
            data-w={chunkWords.join(" ") || undefined}
            data-g={chunkGrammar.join(" ") || undefined}
            data-u={point ? pointKey(grammar.indexOf(point)) : chunkUnderline(chunk, words, spans)}
            data-band={band ? "" : undefined}
            aria-describedby={linked ? undefined : over.map((k) => `${scope}-${k}`).join(" ")}
            // The keyboard's focus ring takes in the furigana, as the marker does: they sit 0.28 em over the chunk's box,
            // and padding on an inline box moves no text.
            className={cn("rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring has-[rt]:pt-[0.28em]", band)}
          >
            {text}
          </Chunk>
        );
      })}
    </span>
  );
}

/**
 * A text set as the sentence page sets its headline, with no outline under it: its tokens in their roles' colours, a
 * word's band underlined, and each chunk a link to its word or grammar point that draws its underline when pointed at
 * or focused. A word's page sets its headword and written forms this way.
 */
export function TokenizedText({
  tokens,
  words,
  grammar,
  characters = {},
  lang = "ja",
  className,
}: {
  tokens: SentenceToken[];
  words: SentenceWord[];
  grammar: SentenceGrammar[];
  characters?: Record<string, string[]>;
  lang?: string;
  className?: string;
}) {
  // A scope of word characters, so it can sit in an attribute selector.
  const scope = `study${useId().replace(/[^\w-]/g, "")}`;
  const spans = sentenceSpans(words, grammar, tokens, lang);
  const style = [sentenceLinkStyle(scope, words.length, grammar.length), underlineStyle(scope, spans, words.length, grammar.length), selectionStyle(scope)].join(
    "\n",
  );
  return (
    <span data-study={scope} data-controller={tokens.length > 0 ? "study-outline" : undefined}>
      {/* Built from indexes and role names alone, so nothing from the data reaches the style. */}
      <style dangerouslySetInnerHTML={{ __html: style }} />
      <OutlinedSentence tokens={tokens} words={words} grammar={grammar} characters={characters} scope={scope} lang={lang} linked className={className} />
    </span>
  );
}

/**
 * The stretch a row covers, as the sentence spells it: each token with furigana over its kanji, as the sentence and
 * every other row of a node set them. A word over several tokens has each token in the colour the sentence sets it in,
 * so an expression such as 好きなように reads in its parts' colours.
 */
function StretchTokens({ span, tokens, roles, characters, lang, coloured }: { span: Span; tokens: SentenceToken[]; roles: Role[]; characters?: Record<string, string[]>; lang: string; coloured: boolean }) {
  return runsOf(span.positions).map((run, r) => (
    <Fragment key={run[0]}>
      {r > 0 && "～"}
      {run.map((p) => {
        const token = tokens[p];
        if (!token) return null;
        return (
          <span key={p} className={coloured ? roleClasses[roles[p] ?? "word"] : undefined}>
            <Furigana text={token.text} segments={alignFurigana(token.text, token.reading, characters)} lang={lang} size="inherit" />
          </span>
        );
      })}
    </Fragment>
  ));
}

function OutlineRows({
  trees,
  tokens,
  roles,
  characters,
  lang,
  scope,
  named,
  visiblePositions: only,
  here,
  nested = false,
}: {
  trees: SpanTree[];
  tokens: SentenceToken[];
  /** Each token's role in the sentence, by position (`tokenRole`). */
  roles: Role[];
  characters: Record<string, string[]>;
  lang: string;
  scope: string;
  named: Set<string>;
  visiblePositions?: ReadonlySet<number> | undefined;
  here?: string | undefined;
  /** Under a row, on its line: each row is a stop on that line. */
  nested?: boolean;
}) {
  return (
    <>
      {trees.map((tree) => {
        // A row the narrowing leaves out is in the page, hidden: the island shows it when a selection takes its tokens.
        const out = only !== undefined && !touches(tree.span.start, tree.span.end, only);
        const { node } = tree.span;
        const matched = node.kind !== "unmatched";
        const id = matched && !named.has(node.key) ? `${scope}-${node.key}` : undefined;
        if (matched) named.add(node.key);
        const stretch = spanText(tree.span, tokens);
        // A linked word leads with its dictionary form, as 起こる for 起こっ. A grammar point or a number leads with
        // its stretch as the sentence spells it.
        const lemma = node.kind === "word" && node.text !== stretch && tree.span.value === undefined;
        const value = tree.span.value !== stretch ? tree.span.value : undefined;
        // The row of the node whose page this is leads nowhere: it's the row as it is, and no link.
        const Row = matched && node.href !== here ? "a" : "div";
        // Furigana on the row's first line make that line taller.
        const ruby = lemma
          ? node.reading !== undefined && node.reading !== node.text
          : tree.span.positions.some((p) => tokens[p]?.reading !== undefined && tokens[p]!.reading !== tokens[p]!.text);
        return (
          <li key={`${node.key}@${tree.span.start}`} hidden={out} className="relative flex flex-col">
            {/* A row under another is a stop on the line it hangs from, a ring in its role's colour, the page's colour inside it so the line doesn't
                show through: centred on the
                line, the list's padding and half its border to the left, and on the row's first line, its padding and
                half a line of its text down, 2px more under furigana. */}
            {/* The line ends at its last row's ring: the last row shown covers what runs on under its ring. A row with a
                row shown after it covers nothing. */}
            {nested && (
              <span
                aria-hidden
                className={cn("absolute -bottom-1 left-[calc(-0.75rem-1px)] w-1 -translate-x-1/2 bg-background [li:has(~li:not([hidden]))>&]:hidden", ruby ? "top-[1.25rem]" : "top-[1.125rem]")}
              />
            )}
            {nested && (
              <span aria-hidden className={cn("absolute left-[calc(-0.75rem-1px)] size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-background", ruby ? "top-[1.25rem]" : "top-[1.125rem]", borderClasses[node.role])} />
            )}
            {/* A linked row is one focus stop, and pointing at it draws its underline. */}
            <Row
              id={id}
              data-row={matched ? node.key : undefined}
              href={matched && Row === "a" ? node.href : undefined}
              // The stretch it covers, which the island narrows the outline by.
              data-span={`${tree.span.start} ${tree.span.end}`}
              // Scrolled to by Tab, it stops below the sticky header, whose height the island sets.
              className={cn(
                "flex scroll-mt-(--outline-head) items-baseline gap-3 rounded-sm px-1 pt-0.5 pb-1.5 outline-none",
                Row === "a" && "hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
              )}
            >
              {/* The row's Japanese, then everything said about it in one column to its right: a long gloss wraps there, never
                  under it. */}
              <span className="flex min-w-0 flex-1 items-baseline gap-x-2">
                <span lang={lang} className={cn("max-w-[50%] shrink-0 text-lg font-medium [overflow-wrap:anywhere]", roleClasses[node.role])}>
                  {lemma ? (
                    <Furigana text={node.text} segments={alignFurigana(node.text, node.reading, characters)} lang={lang} size="inherit" />
                  ) : (
                    <StretchTokens span={tree.span} tokens={tokens} roles={roles} lang={lang} coloured={node.kind === "word" && tree.span.positions.length > 1} {...(characters && { characters })} />
                  )}
                </span>
                {(matched || value !== undefined) && (
                  <span className="flex min-w-0 flex-1 flex-col [overflow-wrap:anywhere]">
                    {value !== undefined && <span className="text-sm text-muted-foreground">{value}</span>}
                    {node.kind === "grammar" ? (
                      // A grammar point's meaning alone: its tokens already stand for it. With no meaning, its name in bold
                      // at the gloss's size says what it is, unless the stretch spells the name already.
                      node.gloss ? (
                        <span lang="en" className="text-sm text-muted-foreground">
                          {node.gloss}
                        </span>
                      ) : (
                        node.text !== stretch && (
                          <span lang={lang} className="text-sm font-semibold text-foreground">
                            {node.text}
                          </span>
                        )
                      )
                    ) : (
                      node.kind === "word" && node.gloss && (
                        <span lang="en" className={cn("text-sm text-muted-foreground", node.open && "truncate")}>
                          {node.gloss}
                        </span>
                      )
                    )}
                    {node.kind === "word" && node.notes && (
                      <span lang="en" className="text-xs text-muted-foreground">
                        {node.notes.join("; ")}
                      </span>
                    )}
                  </span>
                )}
              </span>
              {matched && <LevelDots {...(node.rating !== undefined && { rating: node.rating })} kind={node.kind === "grammar" ? "grammar" : "word"} />}
            </Row>
            {tree.children.length > 0 && (
              // The line its rows hang from is the item's, not the list's: it starts right under the row's first line, the
              // stretch, and runs beside a gloss that wraps onto more lines, so no gap opens between the two. A row whose
              // Japanese carries furigana has a taller first line. It starts 8px under that line, as far from the glyphs
              // above as its end is from the glyphs of the row below. The list keeps the line's room, clear. With every row under it left out, it has no line.
              <span
                aria-hidden
                className={cn("pointer-events-none absolute -bottom-0.5 left-3 border-l-2 [li:not(:has(>ol>li:not([hidden])))>&]:hidden", ruby ? "top-[2.875rem]" : "top-[2.375rem]", borderClasses[node.role])}
              />
            )}
            {tree.children.length > 0 && (
              <ol className="ml-3 flex flex-col border-l-2 border-transparent pl-3">
                <OutlineRows trees={tree.children} tokens={tokens} roles={roles} characters={characters} lang={lang} scope={scope} named={named} visiblePositions={only} here={here} nested />
              </ol>
            )}
          </li>
        );
      })}
    </>
  );
}

/**
 * A sentence's words and grammar points as a tree, as regex101 explains a pattern: a grammar point, or a word over
 * several tokens, holds the words inside it, indented under it on a line in its colour. Each row is one link to its
 * node's page, and leads with a word's dictionary form, or the stretch a grammar point covers as the
 * sentence spells it, furigana over the kanji, then its gloss or summary, and its level as five dots. `visiblePositions` narrows it to the rows of the nodes over those
 * tokens (`narrow.ts`), as the island narrows it to a selection. On a node's own page (`here`, its path) that
 * node's row is the row and no link, as a list leaves out a link to the page it's on. Unmatched rows just
 * show their token with its furigana.
 */
export function SpanOutline({
  tokens,
  words,
  grammar,
  characters = {},
  scope,
  lang = "ja",
  visiblePositions: only,
  here,
  without,
  spans = foldSentenceSpans(sentenceSpans(words, grammar, tokens, lang)),
}: {
  tokens: SentenceToken[];
  words: SentenceWord[];
  grammar: SentenceGrammar[];
  /** By character, its readings: a row's reading splits over its kanji as `alignFurigana` splits it. */
  characters?: Record<string, string[]>;
  scope: string;
  lang?: string;
  /** The positions of the tokens to narrow the outline to. */
  visiblePositions?: readonly number[];
  here?: string;
  /** A node's path: the outline has no row for it, and the rows under it move up. An explanation on a node's own page leaves that node out. */
  without?: string;
  /** Rows already picked for the whole sentence, including its unmatched tokens. */
  spans?: Span[];
}) {
  const roles = sentenceChunks(tokens, words, grammar).flatMap((chunk) => chunk.tokens.map((_, i) => tokenRole(chunk.start + i, chunk, grammar, lang)));
  return (
    <ol aria-label="Words and grammar" data-outline="" data-narrowed={only ? "" : undefined} className="flex flex-col">
      <OutlineRows
        trees={spanForest(spans.filter(({ node }) => node.kind === "unmatched" || node.href !== without))}
        tokens={tokens}
        roles={roles}
        characters={characters}
        lang={lang}
        scope={scope}
        named={new Set()}
        visiblePositions={only && new Set(only)}
        here={here}
      />
    </ol>
  );
}

/**
 * A sentence and its words and grammar points as one thing: the sentence, whatever `children` holds (its
 * translations), then the key to its colours, the heading over the level dots, and the outline. A row and the tokens
 * it covers mark each other; a row draws its underline on the sentence. The key and heading stick to the top of the
 * screen as the outline scrolls. An outline of four rows or fewer shows whole. A longer one starts narrowed to a part
 * of the sentence, its tokens marked (`outlineFocus`): around the node rated just past `beyond`, a reader's rating, or
 * around the hardest node. The island narrows it to the tokens selected in the sentence instead, and to that part again
 * when the selection goes. `mark` marks one key as if pointed at and `visiblePositions` narrows the outline to those tokens, for a
 * story. A word's page outlines its headword this way, its meaning in `children`.
 */
export function SentenceOutline({
  text,
  tokens,
  words,
  grammar,
  characters = {},
  lang = "ja",
  mark,
  visiblePositions: only,
  beyond,
  compact = false,
  includeUnmatched = false,
  here,
  without,
  heading = "h1",
  className,
  children,
}: {
  text: string;
  tokens: SentenceToken[];
  words: SentenceWord[];
  grammar: SentenceGrammar[];
  characters?: Record<string, string[]>;
  lang?: string;
  mark?: string;
  /** The positions of the tokens to narrow the outline to, in place of the part it would start at. */
  visiblePositions?: number[];
  /** A reader's rating: a long outline starts at the node rated just past it. */
  beyond?: number;
  /**
   * A sentence in running content, as an explanation sets one: at the text's size, close-set, with no key over its rows.
   * The same sentence, marks, selection and rows as a page's.
   */
  compact?: boolean;
  /** Show every non-punctuation token, including ones without a word or grammar point. */
  includeUnmatched?: boolean;
  /** The page's own node, as its path: its row is no link. */
  here?: string;
  /** A node's path the outline leaves out. */
  without?: string;
  /** The sentence's element: the page's `h1`, or an `h2` where the page has its own, as a picture's caption does. */
  heading?: "h1" | "h2" | "div";
  /** The headline's size, when it isn't a sentence's: a word's page sets its headword larger. */
  className?: string;
  children?: ReactNode;
}) {
  const Heading = heading;
  // A scope of word characters, so it can sit in an attribute selector and an ID.
  const scope = `study${useId().replace(/[^\w-]/g, "")}`;
  const key = sentenceKey(tokens, words, grammar, lang);
  const spans = sentenceSpans(words, grammar, tokens, lang);
  const rows = includeUnmatched ? sentenceRows(spans, tokens, lang) : spans;
  const narrowedPick = `[data-study="${scope}"]:is([data-selected],:has([data-key][aria-pressed="true"])) [data-outline][data-narrowed]`;
  const style = [
    sentenceLinkStyle(scope, words.length, grammar.length, mark),
    underlineStyle(scope, spans, words.length, grammar.length, mark),
    // A text selection or colour-key pick marks rows by narrowing the outline. When neither is active, pointing at or
    // focusing the sentence can highlight rows in a narrowed outline.
    `${narrowedPick} [data-row]{background-color:transparent !important}`,
    `${narrowedPick} [data-row]:hover{background-color:var(--accent) !important}`,
    selectionStyle(scope),
  ].join("\n");
  const focus = only ?? outlineFocus(rows, tokens.length, beyond);
  const picked = focus && new Set(focus);
  return (
    <div
      data-study={scope}
      data-controller={tokens.length > 0 ? "study-outline" : undefined}
      // The part the outline starts narrowed to, which the island narrows it to again when a selection goes.
      data-focused={focus ? focus.join(" ") : undefined}
      className={cn("flex flex-col", compact ? "gap-1" : "gap-6")}
    >
      {/* Built from indexes and role names alone, so nothing from the data reaches the style. */}
      <style dangerouslySetInnerHTML={{ __html: style }} />
      {/* The heading is named by the sentence, so its readings don't break it up for a screen reader. */}
      <Heading aria-label={text} lang={lang}>
        {tokens.length === 0 ? (
          <span className={cn("inline-block", compact ? "text-lg" : "text-4xl", className)} style={furiganaLines()}>
            {text}
          </span>
        ) : (
          <OutlinedSentence tokens={tokens} words={words} grammar={grammar} characters={characters} scope={scope} lang={lang} className={cn(compact && "text-lg", className)} {...(picked && { picked })} />
        )}
      </Heading>
      {children}
      {rows.length > 0 && (
        <div className="flex flex-col gap-2">
          {!compact && spans.length > 0 && (
            <>
          {/* Its padding above, taken back at rest, keeps the key off the screen's edge while it sticks. */}
              <div data-outline-head="" className="sticky top-0 z-10 -mt-1.5 bg-background">
                <div className="flex items-baseline gap-4 border-b pt-1.5 pb-1.5">
                  <RoleKey roles={key.roles} bands={key.bands} pick className="min-w-0 flex-1 text-muted-foreground" />
                  {/* Over the column of dots, once. */}
                  <span className="mr-1 w-10 shrink-0 text-xs text-muted-foreground">Level</span>
                </div>
              </div>
            </>
          )}
          <SpanOutline tokens={tokens} words={words} grammar={grammar} characters={characters} scope={scope} lang={lang} spans={rows} {...(focus && { visiblePositions: focus })} {...(here && { here })} {...(without && { without })} />
        </div>
      )}
    </div>
  );
}
