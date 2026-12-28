import { Link } from "@/components/ui/link.tsx";
import { Attribution, Tokens } from "./data.tsx";
import type { EntryForm, EntrySentence, Source } from "@/api.ts";
import { cn } from "@/lib/utils.ts";
import { listedTranslation } from "./sentence.tsx";
import { WordHeadword, type HeadwordNode } from "./headword.tsx";

/** The forms other than the headword, on one line: `Also 喰べる (rare kanji) · たべる`. Nothing when there are none. */
export function OtherForms({ headword, forms, lang = "ja", className }: { headword: string; forms: EntryForm[]; lang?: string; className?: string }) {
  const others = forms.filter((f) => f.text !== headword);
  if (others.length === 0) return null;
  return (
    <p className={cn("text-sm text-muted-foreground", className)}>
      Also{" "}
      {others.map((form, i) => (
        <span key={form.text}>
          {i > 0 && " · "}
          <span lang={lang} className="text-base text-foreground">
            {form.text}
          </span>
          {form.tags.length > 0 && <> ({form.tags.map((t) => t.description).join(", ")})</>}
        </span>
      ))}
    </p>
  );
}

export interface WordSummary extends HeadwordNode {
  gloss?: string;
  href: string;
}

/** Words as tiles: reading over headword, the first gloss under. For a few words a page leads with. */
export function WordTiles({ words, label, className }: { words: WordSummary[]; label: string; className?: string }) {
  return (
    <ul aria-label={label} className={cn("grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2", className)}>
      {words.map((w) => (
        <li key={w.href + w.reading}>
          <a
            href={w.href}
            className="flex h-full flex-col gap-1 rounded-lg border bg-card px-3 py-2.5 text-card-foreground transition-colors hover:bg-accent"
          >
            <span lang={w.language} className="text-xs text-muted-foreground">
              {w.reading ?? " "}
            </span>
            <WordHeadword word={w} furigana={false} size="sm" className="text-xl" />
            {w.gloss && <span className="line-clamp-2 text-xs text-muted-foreground">{w.gloss}</span>}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Words as rows, headword and reading on the left, the first gloss on the right: denser than tiles, lighter than a table. */
export function WordRows({ words, label, numbered, className }: { words: WordSummary[]; label: string; numbered?: boolean; className?: string }) {
  return (
    <ol aria-label={label} className={cn("flex flex-col divide-y", className)}>
      {words.map((w, i) => (
        <li key={w.href + w.reading} className="flex items-baseline gap-3 py-2">
          {numbered && <span className="w-5 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{i + 1}</span>}
          <Link href={w.href} lang={w.language} className="shrink-0">
            <WordHeadword word={w} furigana={false} size="sm" />
          </Link>
          {w.reading && (
            <span lang={w.language} className="shrink-0 text-sm text-muted-foreground">
              {w.reading}
            </span>
          )}
          {w.gloss && <span className="min-w-0 flex-1 truncate text-right text-sm text-muted-foreground">{w.gloss}</span>}
        </li>
      ))}
    </ol>
  );
}

/** A word as a large ruby headword over its first gloss: the hero of a word tile or a homepage feature. */
export function WordFeature({ word, className }: { word: WordSummary; className?: string }) {
  return (
    <a href={word.href} className={cn("flex flex-col gap-2 rounded-xl border bg-card p-5 text-card-foreground transition-colors hover:bg-accent", className)}>
      <WordHeadword word={word} size="lg" />
      {word.gloss && <span className="text-sm text-muted-foreground">{word.gloss}</span>}
    </a>
  );
}

/** A sentence over its translations, the page's word marked, each line attributed. Stacked, so a long sentence keeps its width. */
export function SentenceBlock({ sentence, sources, className }: { sentence: EntrySentence; sources: Source[]; className?: string }) {
  return (
    <figure className={cn("flex flex-col gap-1", className)}>
      <blockquote className="text-lg leading-relaxed">
        <span lang={sentence.language}>
          <Tokens tokens={sentence.tokens} lang={sentence.language} />
        </span>
        <Attribution sentence={sentence} sources={sources} />
      </blockquote>
      {sentence.translations.length > 0 && (
        <figcaption className="flex flex-col gap-0.5 text-sm text-muted-foreground">
          {sentence.translations.map((t) => (
            <span key={`${t.sourceId}/${t.ref}`}>
              <span lang={t.language}>{t.text}</span>
              <Attribution sentence={t} sources={sources} />
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}

/** Sentences as stacked blocks, split by rules, each over its first translation. */
export function SentenceStack({ sentences, sources, className }: { sentences: EntrySentence[]; sources: Source[]; className?: string }) {
  return (
    <div className={cn("flex flex-col divide-y", className)}>
      {sentences.map((s) => {
        const translation = listedTranslation(s);
        return <SentenceBlock key={`${s.sourceId}/${s.ref}`} sentence={{ ...s, translations: translation ? [translation] : [] }} sources={sources} className="py-3 first:pt-0" />;
      })}
    </div>
  );
}
