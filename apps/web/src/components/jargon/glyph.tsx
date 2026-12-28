import type { ReactNode } from "react";
import { cn } from "../../lib/utils.ts";

const sizes = {
  sm: "size-12 text-2xl rounded-md",
  md: "size-20 text-5xl rounded-lg",
  lg: "size-32 text-7xl rounded-xl",
  xl: "size-44 text-9xl rounded-xl",
} as const;

// A caption wraps at about the tile's width, so a row of tiles keeps its rhythm.
const captionWidths = { sm: "w-16", md: "w-24", lg: "w-32", xl: "w-44" } as const;

export type GlyphSize = keyof typeof sizes;

/**
 * One character in a square tile, with a dashed centre cross like a writing grid's. A link when it has `href`.
 * `current` marks the character the page is about. `caption` sits under the tile: a meaning, a label, a role.
 * `plain` drops the tile, its border and its cross, and leaves the character alone at the size's type: a page's heading.
 */
export function Glyph({
  text,
  lang = "ja",
  size = "md",
  href,
  title,
  current,
  caption,
  plain,
  className,
}: {
  text: string;
  lang?: string;
  size?: GlyphSize;
  href?: string;
  title?: string;
  current?: boolean;
  caption?: ReactNode;
  plain?: boolean;
  className?: string;
}) {
  const Tile = href ? "a" : "span";
  return (
    <span className={cn("inline-flex w-fit flex-col items-center gap-1.5", className)}>
      <Tile
        href={href}
        title={title}
        lang={lang}
        aria-current={current ? "page" : undefined}
        className={cn(
          "relative flex shrink-0 items-center justify-center leading-none",
          sizes[size],
          plain ? "text-foreground" : "border bg-card text-card-foreground",
          current && !plain && "border-foreground",
          href &&
            "transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        )}
      >
        {!plain && (
          <>
            <span aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed" />
            <span aria-hidden className="pointer-events-none absolute inset-y-0 left-1/2 border-l border-dashed" />
          </>
        )}
        <span lang={lang} className="relative">
          {text}
        </span>
      </Tile>
      {caption && (
        <span
          className={cn(
            "flex flex-col items-center gap-1 text-center text-xs leading-tight text-muted-foreground",
            typeof caption === "string" && "line-clamp-2 block",
            captionWidths[size],
          )}
        >
          {caption}
        </span>
      )}
    </span>
  );
}
