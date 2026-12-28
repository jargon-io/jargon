import { Badge } from "@/components/ui/badge.tsx";
import { cn } from "@/lib/utils.ts";
import { LevelDots } from "./frequency.tsx";
import { Glyph, type GlyphSize } from "./glyph.tsx";

/** A part a character is built from, with what it means and where its page is, when it has one. */
export interface Part {
  text: string;
  meaning?: string;
  href?: string;
}

/**
 * What a character is built from. `equation` reads across, 語 = 言 + 口 + 五; `tree` stacks the character over its parts.
 * The radical's part is marked. A character that is its own only part, such as 食, says so instead.
 */
export function Decomposition({
  text,
  parts,
  radical,
  layout = "equation",
  size = "md",
  lang = "ja",
  className,
}: {
  text: string;
  parts: Part[];
  /** The radical's character and Kangxi number. */
  radical?: { text: string; number: number };
  layout?: "equation" | "tree";
  size?: GlyphSize;
  lang?: string;
  className?: string;
}) {
  const own = parts.filter((p) => p.text !== text);
  const partSize: GlyphSize = size === "xl" || size === "lg" ? "md" : "sm";
  const caption = (part: Part) => (
    <>
      {part.meaning && <span className="line-clamp-2">{part.meaning}</span>}
      {radical?.text === part.text && (
        <Badge variant="outline">
          Radical {radical.number}
        </Badge>
      )}
    </>
  );
  if (own.length === 0) {
    return (
      <p className={cn("text-sm text-muted-foreground", className)}>
        <span lang={lang}>{text}</span> is not built from smaller parts
        {radical?.text === text && <>: it is radical {radical.number} itself</>}.
      </p>
    );
  }
  if (layout === "tree") {
    return (
      <div className={cn("flex flex-col items-center", className)}>
        <Glyph text={text} size={size} lang={lang} current />
        <span aria-hidden className="h-4 border-l" />
        <ul aria-label={`Parts of ${text}`} className="flex justify-center">
          {own.map((part) => (
            // Each part draws its stretch of the bar: from its centre outward, so the bar ends over the first and last parts.
            <li
              key={part.text}
              className="relative flex flex-col items-center px-2 before:absolute before:inset-x-0 before:top-0 before:border-t before:border-border first:before:left-1/2 last:before:right-1/2 only:before:hidden"
            >
              <span aria-hidden className="h-4 border-l" />
              <Glyph text={part.text} href={part.href} size={partSize} lang={lang} caption={caption(part)} />
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div className={cn("flex flex-wrap items-start gap-3", className)}>
      <Glyph text={text} size={partSize} lang={lang} current />
      <span aria-hidden className="flex h-12 items-center text-muted-foreground">=</span>
      {own.map((part, i) => (
        <div key={part.text} className="flex items-start gap-3">
          {i > 0 && <span aria-hidden className="flex h-12 items-center text-muted-foreground">+</span>}
          <Glyph text={part.text} href={part.href} size={partSize} lang={lang} caption={caption(part)} />
        </div>
      ))}
    </div>
  );
}

/** Another written form of a character, named by what it is to it. */
export interface Variant {
  text: string;
  /** What the form is to the character: `Traditional`, `Japanese old form`. A form that is two of them names both. */
  labels: string[];
  href?: string;
  /** The language tag to draw it in, when it isn't the set's: `zh-Hans` for a simplified Chinese form. */
  lang?: string;
}

/**
 * The columns every group of tiles sits in, each tile centred in its own: as many equal columns as fit the width, so a
 * last row with fewer tiles lines up under the row above. In a well (`data-well` on `WellSection`) the columns are
 * three across the well's width, on a phone too, filled from the left: one tile sits in the left third, two in the left
 * two thirds, three fill the row and a fourth starts the next. The larger tiles get two, since three of them are wider
 * than the well beside an article.
 */
const tileGrid = (size: GlyphSize) =>
  cn(
    "grid gap-x-2 gap-y-4",
    size === "sm"
      ? "grid-cols-[repeat(auto-fill,minmax(4rem,1fr))] in-data-well:grid-cols-3"
      : "grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] in-data-well:grid-cols-2",
  );

/** A character's other forms, each a tile with what it is under it. Nothing when there are none. */
export function VariantSet({
  text,
  variants,
  size = "sm",
  lang = "ja",
  className,
}: {
  text: string;
  variants: Variant[];
  size?: GlyphSize;
  lang?: string;
  className?: string;
}) {
  if (variants.length === 0) return null;
  return (
    <ul aria-label={`Other forms of ${text}`} className={cn(tileGrid(size), className)}>
      {variants.map((v) => (
        <li key={v.text} className="flex justify-center">
          <Glyph text={v.text} href={v.href} size={size} lang={v.lang ?? lang} caption={v.labels.join(" · ")} />
        </li>
      ))}
    </ul>
  );
}

/**
 * Characters as a grid of tiles, each linked to its page with its level as five dots and its meaning under it. A grid
 * fills its width with as many columns as fit, and a `paged` one holds `characterGridColumns` once its container is wide
 * enough for them, so a page of `characterGridPage` fills its rows.
 */
export function CharacterGrid({
  characters,
  size = "sm",
  label = "Characters",
  paged = false,
  className,
}: {
  characters: { text: string; meaning?: string; href?: string; lang?: string; rating?: number }[];
  size?: GlyphSize;
  label?: string;
  paged?: boolean;
  className?: string;
}) {
  return (
    // The container a paged grid measures for its fixed columns.
    <div className={cn(paged && "@container", className)}>
      <ul
        aria-label={label}
        className={cn(
          tileGrid(size),
          // `characterGridColumns`, written out for Tailwind to find.
          paged && "@min-[40rem]:grid-cols-9",
        )}
      >
        {characters.map((c) => (
          <li key={c.text} className="flex justify-center">
            <Glyph
              text={c.text}
              href={c.href}
              lang={c.lang}
              size={size}
              title={c.meaning}
              caption={
                <>
                  <LevelDots {...(c.rating !== undefined && { rating: c.rating })} kind="character" className="mt-0 h-1.5 self-center" />
                  {/* A size under the caption's, so a long meaning such as "extravagance" fits the tile's width. */}
                  {c.meaning && <span className="line-clamp-2 text-[0.625rem]">{c.meaning}</span>}
                </>
              }
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
