// Pieces of data the pages and the component system both show: tag codes, a sentence's tokens and who wrote a sentence.
import { useId } from "react";
import { Badge } from "@/components/ui/badge.tsx";
import { Link } from "@/components/ui/link.tsx";
import { Tooltip, TooltipContent } from "@/components/ui/tooltip.tsx";
import { entryPath, licenses, sentenceUrl, type Sentence, type SentenceToken, type Source, type Tag } from "@/api.ts";

/**
 * A tag as its code, an abbreviation whose description shows on hover or focus, with no script. The abbreviation
 * takes focus so a keyboard can show it, and names the description as its own, for screen readers. `first` aligns the
 * description to the code's start, for a code at the start of a row, so it can't run off the left edge.
 */
export function Code({ tag, first = false }: { tag: Tag; first?: boolean }) {
  const id = useId();
  return (
    <Tooltip>
      <Badge variant="outline" asChild>
        {/* Preflight underlines an abbr; a badge has its border. */}
        <abbr tabIndex={0} aria-describedby={id} className="no-underline">
          {tag.code}
        </abbr>
      </Badge>
      <TooltipContent id={id} align={first ? "start" : "center"}>
        {tag.description}
      </TooltipContent>
    </Tooltip>
  );
}

/** Tag codes alone, in a row, each a `Code`. */
export function Codes({ tags }: { tags: Tag[] }) {
  if (tags.length === 0) return null;
  return (
    <div className="flex w-fit flex-wrap gap-1">
      {tags.map((tag, i) => (
        <Code key={tag.code} tag={tag} first={i === 0} />
      ))}
    </div>
  );
}

/** A sentence's tokens: the entry's own word marked, every other linked word a link to its entry. */
export function Tokens({ tokens, lang }: { tokens: SentenceToken[]; lang: string }) {
  // Adjacent marked tokens, the parts of one span, share one mark; adjacent unlinked tokens share one span.
  const runs: SentenceToken[][] = [];
  for (const token of tokens) {
    const last = runs[runs.length - 1];
    const first = last?.[0];
    const joins = first && !token.entry && !first.entry && Boolean(token.marked) === Boolean(first.marked);
    if (joins) last.push(token);
    else runs.push([token]);
  }
  return runs.map((run, i) => {
    const [first] = run;
    const text = run.map((t) => t.text).join("");
    if (first?.marked) {
      return (
        <mark key={i} className="rounded-sm bg-mark font-semibold text-foreground" lang={lang}>
          {text}
        </mark>
      );
    }
    if (first?.entry) {
      return (
        <Link key={i} href={entryPath(first.entry)} lang={lang}>
          {text}
        </Link>
      );
    }
    return (
      <span key={i} lang={lang}>
        {text}
      </span>
    );
  });
}

/**
 * Who wrote a sentence, linked to it at its source, as the source asks for each sentence it shows.
 * Its license shows only when it differs from the source's, which the list names once.
 */
export function Attribution({ sentence, sources }: { sentence: Sentence; sources: Source[] }) {
  const source = sources.find((s) => s.id === sentence.sourceId);
  const url = sentenceUrl(sentence);
  const id = `${source?.name ?? sentence.sourceId} #${sentence.ref}`;
  // The source and ID stay in the link's name, for screen readers, and in its tooltip.
  const label = sentence.author ? (
    <>
      <span className="sr-only">{id} by </span>
      {sentence.author}
    </>
  ) : (
    <>
      <span className="sr-only">{source?.name ?? sentence.sourceId} </span>{`#${sentence.ref}`}
    </>
  );
  const title = sentence.author ? `${id} by ${sentence.author}` : id;
  const license = licenses[sentence.license];
  return (
    <span className="ml-1 text-xs whitespace-nowrap text-muted-foreground">
      {url ? (
        <Link href={url} title={title}>
          {label}
        </Link>
      ) : (
        <span title={title}>{label}</span>
      )}
      {sentence.license !== source?.license && (
        <>, {license ? <Link href={license.url}>{license.name}</Link> : sentence.license}</>
      )}
    </span>
  );
}
