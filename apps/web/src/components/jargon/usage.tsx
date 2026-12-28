// Words and sentences as a reader scans them: dense lists with the meaning at reading size, reading filters, and
// sentences lined up on the word they use.
import type { CSSProperties, ReactNode } from "react";
import { Badge } from "@/components/ui/badge.tsx";
import { Link } from "@/components/ui/link.tsx";
import { licenses, sentenceUrl, type EntrySentence, type Sentence, type SentenceToken, type Source } from "@/api.ts";
import { cn } from "@/lib/utils.ts";
import { markText, twinMarks } from "./twins.ts";
import { Tokens } from "./data.tsx";
import { LevelDots } from "./frequency.tsx";
import { Furigana, type RubySegment } from "./furigana.tsx";
import { listedTranslation } from "./sentence.tsx";

/** A word a list shows: what it is, what it means, how common it is, and its furigana when known. */
export interface ListedWord {
  /** The spelling shown: the form that uses the character a list is about, or the headword. */
  text: string;
  reading?: string;
  gloss?: string;
  language: string;
  href: string;
  /** JmdictFurigana's notation for `text` read as `reading`. */
  furigana?: string;
  /** The word split into runs with their kana, as `alignFurigana` gives it. */
  segments?: RubySegment[];
  /** Its rank among words by frequency, 1 the most common. */
  rank?: number;
  /** Its Zipf value: 6 is once per thousand words, 3 once per million. */
  zipf?: number;
}

/**
 * Words as rows: the word with its furigana, its meaning in the text's size beside it, and its frequency band as five
 * steps at the end. Two columns on a wide screen, filled down the left first, so the order reads the same as on a
 * phone's one column. Denser than tiles, and the meaning stays readable. A word's link is named by the word, so a
 * screen reader doesn't read its furigana, and a word headed the same as another in the list adds what tells it apart.
 */
export function WordList({ words, label, columns = 1, className }: { words: ListedWord[]; label: string; columns?: 1 | 2; className?: string }) {
  const marks = twinMarks(words);
  return (
    <ol
      aria-label={label}
      // The left column holds the first half, rounded up: as many rows as that, filled column by column.
      style={columns === 2 ? ({ "--rows": Math.ceil(words.length / 2) } as CSSProperties) : undefined}
      className={cn(
        "grid grid-cols-[minmax(0,1fr)] gap-x-8",
        columns === 2 && "md:grid-flow-col md:grid-cols-2 md:grid-rows-[repeat(var(--rows),auto)]",
        className,
      )}
    >
      {words.map((w, i) => (
        <li key={w.href + w.text} className="flex items-center gap-3 border-b py-2">
          <a href={w.href} aria-label={marks[i] ? `${w.text} ${markText(marks[i])}` : w.text} className="shrink-0 hover:text-muted-foreground">
            <Furigana text={w.text} reading={w.reading} furigana={w.furigana} segments={w.segments} lang={w.language} size="sm" />
          </a>
          {w.gloss && <span className="min-w-0 flex-1 truncate">{w.gloss}</span>}
          {w.zipf !== undefined && <LevelDots zipf={w.zipf} className="ml-auto" />}
        </li>
      ))}
    </ol>
  );
}

/** A filter a list can be narrowed by: a link to the list narrowed, with how many it holds. */
export interface FilterOption {
  label: ReactNode;
  count?: number;
  href: string;
  current?: boolean;
  lang?: string;
}

/** Filters as a row of links, the current one filled. Each is a URL, so it works with no script. */
export function FilterLinks({ options, label, className }: { options: FilterOption[]; label: string; className?: string }) {
  return (
    <nav aria-label={label} className={cn("flex flex-wrap gap-1.5", className)}>
      {options.map((o) => (
        <Badge key={o.href} variant={o.current ? "default" : "outline"} asChild className="px-2.5 py-1 text-sm font-normal">
          <a href={o.href} aria-current={o.current ? "true" : undefined} lang={o.lang}>
            {o.label}
            {o.count !== undefined && <span className={cn("text-xs tabular-nums", !o.current && "text-muted-foreground")}>{o.count.toLocaleString("en")}</span>}
          </a>
        </Badge>
      ))}
    </nav>
  );
}

/**
 * A small link to a sentence at its source. The author and ID are its tooltip and its name for screen readers: the
 * source asks for them, and a reader has no use for them in the line.
 */
export function SourceLink({ sentence, sources }: { sentence: Sentence; sources: Source[] }) {
  const url = sentenceUrl(sentence);
  if (!url) return null;
  const source = sources.find((s) => s.id === sentence.sourceId)?.name ?? sentence.sourceId;
  const name = `${source} #${sentence.ref}${sentence.author ? ` by ${sentence.author}` : ""}`;
  // A sentence under another license than its source's says so, as the source list's "unless marked" promises.
  const license = sentence.license !== sources.find((s) => s.id === sentence.sourceId)?.license ? licenses[sentence.license] : undefined;
  return (
    <span className="ml-1.5 text-xs whitespace-nowrap text-muted-foreground">
      <Link href={url} title={name} className="text-muted-foreground no-underline hover:text-foreground">
        <span aria-hidden>↗</span>
        <span className="sr-only">{name}</span>
      </Link>
      {license && (
        <>
          {" "}
          <Link href={license.url} className="text-muted-foreground">
            {license.name}
          </Link>
        </>
      )}
    </span>
  );
}

/** A sentence's tokens split around the first run of the page's word: before, the word, after. */
function aroundMark(tokens: SentenceToken[]): [SentenceToken[], SentenceToken[], SentenceToken[]] {
  const start = tokens.findIndex((t) => t.marked);
  if (start < 0) return [[], [], tokens];
  let end = start;
  while (tokens[end + 1]?.marked) end++;
  return [tokens.slice(0, start), tokens.slice(start, end + 1), tokens.slice(end + 1)];
}

/**
 * Sentences lined up on the page's word, a keyword-in-context concordance: what comes before it right-aligned, the word
 * in a column of its own, what follows left-aligned. A row opens to its first translation, with no script.
 */
export function Concordance({ sentences, sources, className }: { sentences: EntrySentence[]; sources: Source[]; className?: string }) {
  return (
    <ul className={cn("flex flex-col text-lg", className)}>
      {sentences.map((s) => {
        const [before, word, after] = aroundMark(s.tokens);
        const translation = listedTranslation(s);
        return (
          <li key={`${s.sourceId}/${s.ref}`} className="border-b">
            <details className="group">
              <summary lang={s.language} className="grid list-none grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-x-1 py-1.5 hover:bg-accent [&::-webkit-details-marker]:hidden">
                {/* Overflow runs off the start, so the words next to the keyword stay in view. */}
                <span className="flex justify-end overflow-hidden whitespace-nowrap">
                  <span>
                    <Tokens tokens={before} lang={s.language} />
                  </span>
                </span>
                <span className="font-semibold whitespace-nowrap">{word.map((t) => t.text).join("")}</span>
                <span className="truncate">
                  <Tokens tokens={after} lang={s.language} />
                </span>
              </summary>
              <div className="flex flex-col gap-0.5 pb-2 text-center text-sm text-muted-foreground">
                <span lang={s.language} className="text-base text-foreground">
                  {s.text}
                </span>
                <span>
                  {translation && <span lang={translation.language}>{translation.text} </span>}
                  <SourceLink sentence={s} sources={sources} />
                </span>
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

/** Words that turn up in the same sentences as the page's word, most often first, each with how many sentences. */
export function Collocates({ words, label, className }: { words: { text: string; href: string; count: number; lang: string }[]; label: string; className?: string }) {
  const max = Math.max(...words.map((w) => w.count), 1);
  return (
    <ol aria-label={label} className={cn("flex flex-col gap-1.5", className)}>
      {words.map((w) => (
        <li key={w.href + w.text} className="grid grid-cols-[5rem_minmax(0,1fr)_2rem] items-center gap-2">
          <Link href={w.href} lang={w.lang} className="truncate text-lg">
            {w.text}
          </Link>
          <span aria-hidden className="h-1.5 rounded-full bg-foreground" style={{ width: `${(w.count / max) * 100}%` }} />
          <span className="text-right text-xs text-muted-foreground tabular-nums">{w.count}</span>
        </li>
      ))}
    </ol>
  );
}
