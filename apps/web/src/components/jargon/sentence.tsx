// A sentence as print sets it, with furigana, its words, particles and grammar points told apart by colour, and the
// keys and style that link it to its words and grammar points both ways (the outline, in `outline.tsx`). Beside it,
// how hard the sentence is.
import {
  type EntrySentence,
  type Sentence,
  type SentenceGrammar,
  type SentenceGrammarUse,
  type SentenceRating,
  type SentenceToken,
  type SentenceWord,
  type SentenceWordUse,
} from "../../api.ts";
import { isWhole, listFirst } from "../../bounds.ts";
import type { Level } from "../../levels.ts";
import { cn } from "../../lib/utils.ts";
import { DistributionBlock, nearerEnd } from "./distribution.tsx";
import { Furigana, furiganaLines, sentenceRuns, type SentenceRun } from "./furigana.tsx";
import { bandClasses, bandOf, keyedRoles, markClasses, roleClasses, tagRole, underlinedBands, wordRole, type Band, type Role } from "./roles.tsx";
import { MachineMark, NodeStack, TranslationRow } from "./rows.tsx";
import { BoundLink } from "./text.tsx";

/** The word each token spells on its own, by position: は in 僕はトム。君は？ at both of its places. */
function tokenWords<W extends SentenceWordUse>(words: W[]): Map<number, W> {
  return new Map(words.flatMap((w) => w.runs.filter((r) => r.length === 1).map((r): [number, W] => [r.position, w])));
}

/**
 * The one translation a list of sentences shows for each, so the list reads as the sentences: the first the API lists,
 * its best. The server lists the translation a model chose as the best first (\`translation_choice\`), then the rest
 * in the dataset's row order, Tatoeba's shortest first with ties broken by Tatoeba's ID; a sentence the model didn't
 * choose for leads with its shortest. So it's the same on every load and every page. None for a sentence with none. A
 * sentence's own page leads with it too, and keeps the others under \`OtherTranslations\`' disclosure.
 */
export function listedTranslation<T>(sentence: { translations: T[] }): T | undefined {
  return sentence.translations[0];
}

/**
 * The translation a sentence's page leads with, under the sentence: the best (\`listedTranslation\`), with the model's
 * mark when a model made it. Nothing for a sentence with none.
 */
export function LeadTranslation({ translations }: { translations: Sentence[] }) {
  const best = listedTranslation({ translations });
  if (!best) return null;
  return (
    <div aria-label="Translations" role="group">
      <p lang={best.language} className="text-xl tracking-tight">
        {best.text}
        <MachineMark translation={best} />
      </p>
    </div>
  );
}

/**
 * A sentence's translations after the one its page leads with, under a disclosure that says how many, which opens with
 * no script. A sentence's page sets it under the lead translation. A sentence with one translation shows nothing.
 * \`open\` opens it, for a story. A sentence with more than the API's bound of them (\`total\`, \`src/bounds.ts\`) shows
 * the first, the count of them all in the disclosure's line, and a link under them to \`href\`, the page with them all,
 * where the disclosure is open.
 */
export function OtherTranslations({
  translations,
  total,
  href,
  open = false,
}: {
  translations: Sentence[];
  total?: number;
  /** The page's URL with every translation, or with the first. */
  href?: (all: boolean) => string;
  open?: boolean;
}) {
  const others = translations.slice(1);
  if (others.length === 0) return null;
  // The others of them all: the best isn't one.
  const count = total === undefined ? others.length : total - 1;
  const whole = isWhole(translations.length, total);
  return (
    <details open={open || whole} className="text-muted-foreground">
      <summary className="w-fit text-sm hover:text-foreground">
        {count} other translation{count === 1 ? "" : "s"}
      </summary>
      <NodeStack label="Other translations" className="mt-1.5">
        {others.map((t) => (
          <TranslationRow key={`${t.sourceId}/${t.ref}`} translation={t} />
        ))}
      </NodeStack>
      {href && <BoundLink list="translations" shown={others.length} total={count} first={listFirst - 1} href={href} className="mt-2 block" />}
    </details>
  );
}

/**
 * A sentence's translations: the best leads
 * (\`LeadTranslation\`), and the others sit under their disclosure (\`OtherTranslations\`).
 */
export function Translations(props: { translations: Sentence[]; total?: number; href?: (all: boolean) => string; open?: boolean }) {
  if (props.translations.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <LeadTranslation translations={props.translations} />
      <OtherTranslations {...props} />
    </div>
  );
}

/**
 * A run of tokens a sentence sets as one: a word the analyzer split into several tokens, such as お + 客 + 様, or one
 * token. `word` is the word it spells, `parts` the words its tokens spell on their own, and `grammar` the grammar
 * points any of its tokens spell. A list of sentences has where each word and grammar point is and no more.
 */
export interface Chunk<W extends SentenceWordUse = SentenceWord, G extends SentenceGrammarUse = SentenceGrammar> {
  start: number;
  tokens: SentenceToken[];
  word?: W;
  parts: W[];
  grammar: G[];
}

/**
 * A sentence's tokens as chunks, in order: the longest word spelled by several tokens that starts at a token takes
 * them all, and every other token is a chunk of its own.
 */
export function sentenceChunks<W extends SentenceWordUse, G extends SentenceGrammarUse>(tokens: SentenceToken[], words: W[], grammar: G[]): Chunk<W, G>[] {
  const single = tokenWords(words);
  const spans = new Map<number, { word: W; length: number }>();
  for (const w of words) {
    for (const r of w.runs) {
      if (r.length > 1 && r.length > (spans.get(r.position)?.length ?? 0)) spans.set(r.position, { word: w, length: r.length });
    }
  }
  const chunks: Chunk<W, G>[] = [];
  for (let start = 0; start < tokens.length; ) {
    const span = spans.get(start);
    const length = Math.min(span?.length ?? 1, tokens.length - start);
    const positions = Array.from({ length }, (_, i) => start + i);
    const word = span?.word ?? single.get(start);
    const parts = span ? [...new Set(positions.flatMap((p) => single.get(p) ?? []))].filter((w) => w !== word) : [];
    chunks.push({
      start,
      tokens: tokens.slice(start, start + length),
      ...(word && { word }),
      parts,
      grammar: grammar.filter((g) => g.positions.some((p) => p >= start && p < start + length)),
    });
    start += length;
  }
  return chunks;
}

/** How a token inflects its word, in words: "continuative form of だ", or "なる before た" for a stem. */
export function inflectionText(inflection: NonNullable<SentenceToken["inflection"]>): string {
  return inflection.before === undefined ? `${inflection.form} of ${inflection.word}` : `${inflection.word} before ${inflection.before}`;
}

/** A token's inflection as its tooltip in the sentence names it, with the text as written: "に, continuative form of だ". */
export const tokenInflection = (token: SentenceToken) => (token.inflection ? `${token.text}, ${inflectionText(token.inflection)}` : undefined);

/**
 * A token's role: a grammar point's when it spells one. Else a token that is a chunk of its own is the kind its
 * analyzer tagged it in this sentence, or its word's when it has no tag. A word over several tokens is one kind, its
 * dictionary's: 気に入る is a verb. When its dictionary names no kind, as for the expression これから, each token keeps
 * its own.
 */
export function tokenRole(position: number, chunk: Chunk<SentenceWordUse, SentenceGrammarUse>, grammar: SentenceGrammarUse[], lang: string): Role {
  if (grammar.some((g) => g.positions.includes(position))) return "grammar";
  const tag = chunk.tokens[position - chunk.start]?.pos;
  if (chunk.tokens.length === 1) return tagRole(tag, chunk.word?.pos, lang);
  const whole = chunk.word ? wordRole(chunk.word.pos, lang) : "word";
  return whole === "word" && tag !== undefined ? tagRole(tag, undefined, lang) : whole;
}

/** True for a chunk whose word a band can underline: any word but a particle. */
export const banded = (chunk: Chunk<SentenceWordUse, SentenceGrammarUse>, lang: string) => chunk.word !== undefined && wordRole(chunk.word.pos, lang) !== "particle";

const textSizes = { md: "text-lg", lg: "text-4xl" } as const;

/**
 * A sentence as running text, as print sets it: furigana over each token's kanji, from the analyzer's reading, split
 * per character where `characters` gives the readings to split by. Tokens a list marks, the page's word or pattern, are
 * set in a mark. A sentence with no tokens shows its text alone.
 */
export function SentenceText({
  text,
  tokens,
  characters = {},
  lang = "ja",
  size = "md",
  className,
}: {
  text: string;
  tokens: SentenceToken[];
  /** By character: its readings, to split a token's furigana over its kanji. */
  characters?: Record<string, string[]>;
  lang?: string;
  size?: keyof typeof textSizes;
  className?: string;
}) {
  if (tokens.length === 0) {
    return (
      <span lang={lang} className={cn(textSizes[size], className)}>
        {text}
      </span>
    );
  }
  const fitted = sentenceRuns(tokens, characters);
  // Adjacent marked tokens, the pieces of one word or pattern, share one mark.
  const runs: { marked: boolean; tokens: { token: SentenceToken; run: SentenceRun }[] }[] = [];
  tokens.forEach((token, i) => {
    const last = runs.at(-1);
    const entry = { token, run: fitted[i]! };
    if (last && last.marked === Boolean(token.marked)) last.tokens.push(entry);
    else runs.push({ marked: Boolean(token.marked), tokens: [entry] });
  });
  const words = (run: (typeof runs)[number]) =>
    run.tokens.map(({ token, run: fit }, i) => (
      <Furigana
        key={i}
        text={token.text}
        {...fit}
        lang={lang}
        size="inherit"
        ruby="lg"
        // A heading's sentence keeps the furigana's weight; a list's reads at the text's, and a mark's at the mark's.
        className={size === "md" ? (run.marked ? "font-semibold" : "font-normal") : undefined}
      />
    ));
  return (
    <span lang={lang} className={cn(textSizes[size], "inline-block break-keep", className)} style={furiganaLines()}>
      {runs.map((run, i) =>
        run.marked ? (
          <mark key={i} className={cn(markClasses, "font-semibold")}>
            {words(run)}
          </mark>
        ) : (
          words(run)
        ),
      )}
    </span>
  );
}

/**
 * The roles and bands a sentence's tokens are set in, for a key to its colours: a word's role only where no grammar
 * point colours its tokens, and a band only on a word set in its own colour.
 */
export function sentenceKey(tokens: SentenceToken[], words: SentenceWordUse[], grammar: SentenceGrammarUse[], lang = "ja"): { roles: Role[]; bands: Band[] } {
  const roles = new Set<Role>();
  const bands = new Set<Band>();
  for (const chunk of sentenceChunks(tokens, words, grammar)) {
    chunk.tokens.forEach((_, i) => roles.add(tokenRole(chunk.start + i, chunk, grammar, lang)));
    if (chunk.word && banded(chunk, lang)) bands.add(bandOf(chunk.word.rating));
  }
  return {
    roles: keyedRoles.filter((r) => roles.has(r)),
    bands: underlinedBands.filter((b) => bands.has(b)),
  };
}

/** The key a word or grammar point is linked by between the sentence and its outline: `w` or `g` and its index. */
export const wordKey = (i: number) => `w${i}`;
export const pointKey = (i: number) => `g${i}`;

/** The keys of a sentence's words and grammar points, as `sentenceLinkStyle` links them. */
export function linkKeys(words: number, grammar: number): string[] {
  return [...Array.from({ length: words }, (_, i) => wordKey(i)), ...Array.from({ length: grammar }, (_, i) => pointKey(i))];
}

/**
 * The selectors under which the study `s` marks key `k`: a chunk that spells it, or a row for it, focused or pointed
 * at. Focus wins: while anything in the study holds focus, a tapped or tabbed-to chunk or row, pointing marks nothing.
 * A chunk holds focus while a link inside it does, as the lines' labels are.
 */
export function linkSources(s: string, k: string): string[] {
  const chunk = k.startsWith("g") ? "data-g" : "data-w";
  return [
    `${s}:has([${chunk}~=${k}]:focus-within)`,
    `${s}:has([data-row=${k}]:focus-within)`,
    `${s}:not(:has(:focus)):has([${chunk}~=${k}]:hover)`,
    `${s}:not(:has(:focus)):has([data-row=${k}]:hover)`,
  ];
}

/** The keys of the words and grammar points a token spells: the words of its own and of any span it's in. */
export function tokenKeys(position: number, words: SentenceWordUse[], grammar: SentenceGrammarUse[]): { words: string[]; grammar: string[] } {
  return {
    words: words.flatMap((w, i) => (w.positions.includes(position) ? [wordKey(i)] : [])),
    grammar: grammar.flatMap((g, i) => (g.positions.includes(position) ? [pointKey(i)] : [])),
  };
}

/**
 * The style that links a sentence to its outline, for the element `scope` names: pointing at or focusing a chunk marks
 * its words' and grammar points' rows and every token that spells them, a grammar point's whole span and a word's
 * other uses; pointing at or focusing a row marks it and the tokens that spell it. Focus wins over pointing. `:has()` does it, so it needs no script. `mark` marks one key as if pointed at, for a story.
 */
export function sentenceLinkStyle(scope: string, words: number, grammar: number, mark?: string): string {
  const s = `[data-study="${scope}"]`;
  const round = "border-radius:var(--radius-sm)";
  const rules: string[] = [];
  for (const k of linkKeys(words, grammar)) {
    const token = k.startsWith("g") ? "data-gt" : "data-wt";
    const sources = linkSources(s, k);
    const scopes = k === mark ? [...sources, s] : sources;
    // Each side marks the other and itself: a chunk every token of its words and grammar points, wherever they are.
    const all = (target: string) => scopes.map((from) => `${from} ${target}`).join(",");
    rules.push(`${all(`[data-row=${k}]`)}{background-color:var(--mark);${round}}`);
    // A token's text and its furigana each take a highlight of their own height, as a list's mark does.
    rules.push(`${all(`[${token}~=${k}]`)}{background:var(--mark-text);${round}}`);
    rules.push(`${all(`[${token}~=${k}] rt>span`)}{background-color:var(--mark);border-radius:var(--radius-sm) var(--radius-sm) 0 0}`);
  }
  return rules.join("\n");
}

/** True for a chunk whose every token a list marks. */
const wholeMark = (chunk: Chunk<SentenceWordUse, SentenceGrammarUse>, marks: boolean[]) => chunk.tokens.every((_, i) => marks[chunk.start + i]);

// A list's sentence reads at the text's weight, as its furigana does; a heading's keeps the furigana's.
const annotatedSizes = { md: { text: "text-lg", token: "font-normal" }, lg: { text: "text-4xl", token: "" } } as const;

/**
 * One chunk in its sentence: its tokens in their roles' colours, furigana included, underlined by its word's band. A
 * token a list marks, the page's word or pattern, is set in a mark, in its role's colour still. It takes no focus and
 * links nothing: a list's row links the sentence to its page.
 */
function SentenceChunk({
  chunk,
  grammar,
  runs,
  lang,
  size,
  marks,
}: {
  chunk: Chunk<SentenceWordUse, SentenceGrammarUse>;
  grammar: SentenceGrammarUse[];
  /** The sentence's tokens split into runs with their furigana, by position. */
  runs: SentenceRun[];
  lang: string;
  size: keyof typeof annotatedSizes;
  /** The sentence's tokens that are marked, by position: adjacent ones read as one mark. */
  marks: boolean[];
}) {
  const whole = wholeMark(chunk, marks);
  const text = chunk.tokens.map((token, i) => {
    const position = chunk.start + i;
    const furigana = (weight: string) => (
      <Furigana
        key={i}
        text={token.text}
        {...runs[position]}
        lang={lang}
        size="inherit"
        ruby="lg"
        className={weight || undefined}
      />
    );
    const marked = marks[position];
    const coloured = (
      <span key={i} className={roleClasses[tokenRole(position, chunk, grammar, lang)]}>
        {furigana(marked && size === "md" ? "font-semibold" : annotatedSizes[size].token)}
      </span>
    );
    // The sentence wraps a chunk that's all marked, and its marked neighbours, in one mark.
    if (!marked || whole) return coloured;
    return (
      <mark key={i} className={markClasses}>
        {coloured}
      </mark>
    );
  });
  if (!chunk.word && chunk.grammar.length === 0) return <>{text}</>;
  const band = chunk.word && banded(chunk, lang) ? bandClasses[bandOf(chunk.word.rating)] : "";
  // In a list the sentence is one link to its page, so a chunk takes no focus and points at no row. The line may break
  // between any two of its tokens, and its band goes on across the break.
  return <span className={band || undefined}>{text}</span>;
}

/**
 * A sentence as running text, as print sets it, with furigana over each token's kanji, every token on one baseline.
 * Each token and its furigana are in its role's colour: a word's part of speech, a particle or a grammar point. A word
 * less common than occasional is underlined in its level's hue. A token a list marks, the page's word or pattern, is set in a
 * mark, a box its colour shows through. `size` is `md` for a sentence in a list, which this sets; a sentence's own page sets its
 * sentence with `OutlinedSentence`, linked to its outline. A sentence with no tokens shows its text alone.
 */
export function AnnotatedSentence({
  text,
  tokens,
  words,
  grammar,
  characters = {},
  lang = "ja",
  size = "lg",
  className,
}: {
  text: string;
  tokens: SentenceToken[];
  words: SentenceWordUse[];
  grammar: SentenceGrammarUse[];
  /** By character: its readings, to split a token's furigana over its kanji. */
  characters?: Record<string, string[]>;
  lang?: string;
  size?: keyof typeof annotatedSizes;
  className?: string;
}) {
  if (tokens.length === 0) return <SentenceText text={text} tokens={tokens} lang={lang} size={size} className={className} />;
  const marks = tokens.map((t) => Boolean(t.marked));
  const fitted = sentenceRuns(tokens, characters);
  // Adjacent chunks that are all marked, the pieces of one word or pattern, share one mark.
  const runs: { marked: boolean; chunks: Chunk<SentenceWordUse, SentenceGrammarUse>[] }[] = [];
  for (const chunk of sentenceChunks(tokens, words, grammar)) {
    const marked = wholeMark(chunk, marks);
    const last = runs.at(-1);
    if (last && last.marked === marked) last.chunks.push(chunk);
    else runs.push({ marked, chunks: [chunk] });
  }
  const set = (chunk: Chunk<SentenceWordUse, SentenceGrammarUse>) => (
    <SentenceChunk key={chunk.start} chunk={chunk} grammar={grammar} runs={fitted} lang={lang} size={size} marks={marks} />
  );
  return (
    <span lang={lang} className={cn(annotatedSizes[size].text, "inline-block break-keep", className)} style={furiganaLines()}>
      {runs.map((run) =>
        run.marked ? (
          <mark key={run.chunks[0]!.start} className={markClasses}>
            {run.chunks.map(set)}
          </mark>
        ) : (
          run.chunks.map(set)
        ),
      )}
    </span>
  );
}

/** The classes of the link around a listed sentence: pointed at, every colour in it gives way to the muted text's. */
export const listedSentenceLink = "hover:text-muted-foreground hover:**:text-muted-foreground";

/**
 * A sentence in a list, in the colours its own page sets it in: its furigana, each word in its part of speech's colour,
 * its particles and grammar points in theirs, and the list's page's word or pattern marked. It links nothing and takes
 * no focus: the row that holds it links to the sentence's page. `className` sets another size. A response from before
 * a listed sentence had its words is set in one colour, as `SentenceText` sets it.
 */
export function ListedSentence({ sentence, className }: { sentence: EntrySentence; className?: string }) {
  if (!sentence.words) return <SentenceText text={sentence.text} tokens={sentence.tokens} lang={sentence.language} className={className} />;
  return (
    <AnnotatedSentence
      text={sentence.text}
      tokens={sentence.tokens}
      words={sentence.words ?? []}
      grammar={sentence.grammar ?? []}
      lang={sentence.language}
      size="md"
      className={className}
    />
  );
}

/**
 * How hard a sentence is among its language's rated sentences: where it sits among them, counted from the easiest,
 * under a curve of how many sentences are about as hard as the one at each place, over its level from its rating, the
 * scale its words' dots are on, and a line over the curve: "Among the easiest 50% of sentences".
 */
export function RatingPanel({
  rating,
  level = rating.level,
  share = rating.rank / rating.total,
  noun = "sentences",
  className,
}: {
  rating: SentenceRating;
  /** Its level, when it's cut otherwise than a sentence's: a grammar point's is cut as a word's. */
  level?: Level;
  /** Its place from the easy end, 0 to 1, when its rank alone doesn't say it: the middle of a grammar point's tie. */
  share?: number;
  noun?: string;
  className?: string;
}) {
  const end = nearerEnd(share);
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <DistributionBlock
        distribution={rating.distribution}
        share={share}
        level={level}
        names="difficulty"
        label={`Among the ${end.far ? "hardest" : "easiest"} ${end.within} of ${noun}`}
      />
    </div>
  );
}

/**
 * One chunk as a list's sentence sets it, for a block that lays a sentence's chunks out itself: its tokens
 * in their roles' colours, and a chunk whose every token is marked inside the mark a list wraps a marked run in. The
 * marks are the site's highlight, so a block follows whichever variant the site draws.
 */
export function ChunkInSentence(props: Parameters<typeof SentenceChunk>[0]) {
  const { chunk, marks } = props;
  const inner = <SentenceChunk {...props} />;
  return wholeMark(chunk, marks) ? <mark className={markClasses}>{inner}</mark> : inner;
}
