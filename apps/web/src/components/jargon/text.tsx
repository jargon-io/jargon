import type { ReactNode } from "react";
import { isCut, isWhole, listFirst } from "../../bounds.ts";
import { queryLinkRel } from "../../links.ts";
import { listLink } from "./list-frame.tsx";
import { Badge } from "../ui/badge.tsx";
import { Link } from "../ui/link.tsx";
import { Separator } from "../ui/separator.tsx";
import { cn } from "../../lib/utils.ts";

const headwordSizes = { md: "text-3xl", lg: "text-5xl", xl: "text-7xl" } as const;

/** A word with its reading above it as ruby. The reading is left out when it's the same as the word. */
export function Headword({
  text,
  reading,
  lang = "ja",
  size = "lg",
  className,
}: {
  text: string;
  reading?: string;
  lang?: string;
  size?: keyof typeof headwordSizes;
  className?: string;
}) {
  return (
    <span lang={lang} className={cn("font-medium", headwordSizes[size], className)}>
      {reading && reading !== text ? (
        // A short reading centres over the word, instead of spreading across it.
        <ruby className="[ruby-align:center]">
          {text}
          <rp>(</rp>
          <rt className="text-[0.32em] font-normal">{reading}</rt>
          <rp>)</rp>
        </ruby>
      ) : (
        text
      )}
    </span>
  );
}

/**
 * A reading as KANJIDIC2 writes it, with its parts told apart: a kun reading's okurigana after the `.` are muted,
 * and the `-` of a prefix or suffix reading is muted. `まな.ぶ` shows まな and a lighter ぶ.
 */
export function Reading({ text, lang = "ja", className }: { text: string; lang?: string; className?: string }) {
  const match = /^(-?)([^.-]+)(?:\.([^-]+))?(-?)$/.exec(text);
  if (!match) return <span lang={lang} className={className}>{text}</span>;
  const [, before, stem, okurigana, after] = match;
  return (
    <span lang={lang} className={className}>
      {before && <span lang={lang} className="text-muted-foreground">{before}</span>}
      {stem}
      {okurigana && <span lang={lang} className="text-muted-foreground">{okurigana}</span>}
      {after && <span lang={lang} className="text-muted-foreground">{after}</span>}
    </span>
  );
}

/**
 * A reading a group lists as more than its text: a link to its words, say, `current` when the page is narrowed to it,
 * and `count`, how many words it reads, shown as a badge in the chip.
 */
export interface ReadingChip {
  text: string;
  href?: string;
  current?: boolean;
  count?: number;
}

/**
 * A labelled group of readings, each a chip. A reading given as a link is a chip that links, filled when it's current,
 * so a group can narrow a list with no script. A reading with a count carries it as a badge, the gap before the badge
 * as wide as the space after it; a reading counted at none has no badge and is set muted. `children` follows the chips:
 * the words that use them, say. `noun` names what a count counts, for a screen reader: words, or a list's items.
 */
export function ReadingGroup({
  label,
  readings,
  lang = "ja",
  noun = "words",
  frame = false,
  children,
  className,
}: {
  label: ReactNode;
  readings: (string | ReadingChip)[];
  lang?: string;
  noun?: string;
  frame?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <FieldLabel>{label}</FieldLabel>
      <ul className="flex flex-wrap gap-1.5">
        {readings.map((reading) => {
          const r: ReadingChip = typeof reading === "string" ? { text: reading } : reading;
          const count = r.count ?? 0;
          const badge = count > 0;
          // Edit: a chip with a badge takes the badge's gap on its right, less the border, so the badge sits evenly.
          const chip = cn("px-2.5 py-1 text-base font-normal", badge && "gap-1.5 pr-[calc(--spacing(1.5)-1px)]", r.count === 0 && !r.current && "text-muted-foreground");
          const content = (
            <>
              <Reading text={r.text} lang={lang} />
              {badge && (
                // Edit: in the filled chip the badge takes the chip's own colours, outlined in them and on its fill, hovered or not,
                // so it doesn't stand out.
                <Badge
                  variant={r.current ? "default" : "secondary"}
                  className={cn("px-1.5 font-normal tabular-nums", r.current && "border-current", r.current && r.href && "bg-transparent")}
                >
                  <span className="sr-only">{`, ${noun}: `}</span>
                  {count.toLocaleString("en")}
                </Badge>
              )}
            </>
          );
          return (
            <li key={r.text}>
              {r.href ? (
                <Badge variant={r.current ? "default" : "outline"} asChild className={chip}>
                  <a {...(frame ? listLink(r.href) : { href: r.href })} aria-current={r.current ? "true" : undefined}>
                    {content}
                  </a>
                </Badge>
              ) : (
                <Badge variant="outline" className={chip}>
                  {content}
                </Badge>
              )}
            </li>
          );
        })}
      </ul>
      {children}
    </div>
  );
}

/** The small label over a block of data: a field's name, not a heading. */
export function FieldLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("text-xs font-medium text-muted-foreground", className)}>{children}</div>;
}

/** A titled block of a page, lighter than a Section: the title is a small label, so the data under it leads. */
export function Block({
  title,
  aside,
  children,
  className,
}: {
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex flex-col gap-3", className)}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-xs font-medium text-muted-foreground">{title}</h2>
        {aside && <div className="text-xs text-muted-foreground">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

/**
 * The link of a bounded list (`src/bounds.ts`): to every row when the list shows only its first, naming how many there
 * are, and back to the first rows when it shows them all. Nothing for a list too short to cut. `href` is the page's URL
 * with the list whole or cut, its other parameters kept, and `first` how many rows the cut list shows.
 */
export function BoundLink({
  list,
  shown,
  total,
  first = listFirst,
  href,
  className,
}: {
  list: "senses" | "translations";
  shown: number;
  total: number | undefined;
  first?: number | string;
  href: (all: boolean) => string;
  className?: string;
}) {
  if (isCut(shown, total)) {
    const target = href(true);
    return (
      <Link data-bound-link={list} href={target} rel={queryLinkRel(target)} className={cn("w-fit text-xs", className)}>
        All {total!.toLocaleString("en")}
      </Link>
    );
  }
  if (isWhole(shown, total)) {
    const target = href(false);
    return (
      <Link data-bound-link={list} href={target} rel={queryLinkRel(target)} className={cn("w-fit text-xs", className)}>
        First {first}
      </Link>
    );
  }
  return null;
}

const leadSizes ={ md: "text-xl", lg: "text-3xl" } as const;

/** What something means, first meaning first: it leads at a large size, the rest follow muted on one line. */
export function MeaningLead({
  meanings,
  lang = "en",
  size = "lg",
  className,
}: {
  meanings: string[];
  lang?: string;
  size?: keyof typeof leadSizes;
  className?: string;
}) {
  const [first, ...rest] = meanings;
  if (!first) return null;
  return (
    <p lang={lang} className={cn("flex flex-col gap-1", className)}>
      <span className={cn("font-medium tracking-tight", leadSizes[size])}>{first}</span>
      {rest.length > 0 && <span className="text-muted-foreground">{rest.join(" · ")}</span>}
    </p>
  );
}

export interface Fact {
  label: string;
  value: ReactNode;
  /** A longer form of the value, as a tooltip: the source, the scheme's full name. */
  title?: string;
}

/** Facts in a row, each a small label over its value, split by rules. Wraps on a narrow screen. */
export function FactStrip({ facts, className }: { facts: Fact[]; className?: string }) {
  return (
    <dl className={cn("flex flex-wrap items-stretch gap-x-5 gap-y-3", className)}>
      {facts.map((fact, i) => (
        <div key={fact.label} className="flex items-stretch gap-5">
          {i > 0 && <Separator orientation="vertical" className="h-auto" />}
          <div className="flex flex-col gap-0.5" title={fact.title}>
            <dt className="text-xs text-muted-foreground">{fact.label}</dt>
            <dd className="font-medium tabular-nums">{fact.value}</dd>
          </div>
        </div>
      ))}
    </dl>
  );
}

/**
 * Facts as a list, one row each: its label left, its value right. For a side rail. Each row lays out on its own, so a
 * long label in one row doesn't narrow the values of the others. With no facts it renders nothing, so a well's section
 * holds no empty list and no gap before one.
 */
export function FactList({ facts, label, className }: { facts: Fact[]; label?: string; className?: string }) {
  if (facts.length === 0) return null;
  return (
    <dl aria-label={label} className={cn("flex flex-col gap-2 text-sm", className)}>
      {facts.map((fact) => (
        <div key={fact.label} className="flex items-baseline justify-between gap-4" title={fact.title}>
          <dt className="shrink-0 text-muted-foreground">{fact.label}</dt>
          <dd className="min-w-0 text-right font-medium tabular-nums">{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A number large, its label under it, as a link when it has `href`. */
export function Stat({ label, value, href, className }: { label: string; value: number; href?: string; className?: string }) {
  const Root = href ? "a" : "div";
  return (
    <Root
      href={href}
      className={cn(
        "flex flex-col gap-1 rounded-xl border bg-card px-4 py-3 text-card-foreground",
        href && "transition-colors hover:bg-accent",
        className,
      )}
    >
      <span className="text-xl font-semibold tracking-tight tabular-nums sm:text-2xl">{value.toLocaleString("en")}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </Root>
  );
}

// Japanese characters and the punctuation and brackets that go with them.
const japaneseRun = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff01-\uff60ー～]+/gu;

/** Text in another language with each run of Japanese in it marked `lang="ja"`. */
export function MarkJapanese({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(japaneseRun)) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    parts.push(
      <span key={match.index} lang="ja">
        {match[0]}
      </span>,
    );
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}
