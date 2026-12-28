// A character drawn from its strokes, with the parts it's built from where they sit in it. The strokes are KanjiVG's:
// paths on a 109 by 109 grid, grouped by the part they belong to.
import type { StrokeGroup } from "@jargon/db";
import { cn } from "../../lib/utils.ts";
import { joinParts, partsOf, strokesOf } from "./parts.ts";

export type { StrokeGroup };
export { joinParts, partsOf, strokesOf };

/** A part a map shows, with what it means and where its page is. */
export interface PartInfo {
  meaning?: string;
  href?: string;
}

/** The text a group is labelled by: its element, or the elements of the groups inside it. */
function partLabel(group: StrokeGroup): string {
  return group.element ?? group.parts.map(partLabel).join(" ");
}

// How far a part moves away from the others, by its position, in grid units.
const pulls: Record<string, [number, number]> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };

/** The writing grid's dashed centre cross, in the border's colour. */
function GridCross({ inset }: { inset: number }) {
  return (
    <g className="stroke-border" strokeWidth={1} strokeDasharray="3 3">
      <line x1={-inset} y1={54.5} x2={109 + inset} y2={54.5} />
      <line x1={54.5} y1={-inset} x2={54.5} y2={109 + inset} />
    </g>
  );
}

/**
 * A character drawn from its strokes with its parts pulled apart, each along the side it sits on: 語's 言 to the
 * left and 吾 to the right, 学's top above 子. A character with no parts is drawn whole.
 */
export function ExplodedGlyph({
  group,
  spread = 10,
  className,
}: {
  group: StrokeGroup;
  /** How far each part moves, in units of the 109-unit grid. */
  spread?: number;
  className?: string;
}) {
  const pad = spread + 4;
  const parts = partsOf(group);
  const name = group.element ?? "Character strokes";
  // A stroke two parts share, such as the top of 主's 亠 and 王, is drawn once where they move the same way, and with
  // each where they move apart.
  const drawn = new Map<string, Set<string>>();
  return (
    <svg
      role="img"
      aria-label={parts.length > 0 ? `${name}: ${parts.map(partLabel).join(", ")}` : name}
      viewBox={`${-pad} ${-pad} ${109 + 2 * pad} ${109 + 2 * pad}`}
      className={cn("aspect-square w-full", className)}
    >
      <GridCross inset={pad} />
      <g fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
        {group.strokes.map((d, i) => (
          <path key={i} d={d} />
        ))}
        {parts.map((part, i) => {
          const [x, y] = pulls[part.position ?? ""] ?? [0, 0];
          const key = `${x},${y}`;
          const here = drawn.get(key) ?? new Set(x === 0 && y === 0 ? group.strokes : []);
          drawn.set(key, here);
          const strokes = strokesOf(part).filter((d) => !here.has(d));
          for (const d of strokes) here.add(d);
          return (
            <g key={i} transform={`translate(${x * spread} ${y * spread})`}>
              <title>{partLabel(part)}</title>
              {strokes.map((d, j) => (
                <path key={j} d={d} />
              ))}
            </g>
          );
        })}
      </g>
    </svg>
  );
}

/** Shows each new stroke over the strokes already drawn. */
export function StrokeOrder({ paths }: { paths: readonly string[] }) {
  return (
    <details>
      <summary className="cursor-pointer">Stroke order</summary>
      <ol className="mt-3 flex flex-wrap gap-2" role="list">
        {paths.map((path, index) => (
          <li key={index} className="flex flex-col items-center gap-1 text-xs">
            <svg aria-hidden viewBox="0 0 109 109" className="size-14 rounded-md border bg-card p-1">
              <g fill="none" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">
                <g className="stroke-border">
                  {paths.slice(0, index).map((previous, i) => <path key={i} d={previous} />)}
                </g>
                <path d={path} stroke="currentColor" />
              </g>
            </svg>
            <span>{index + 1}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

/** One part in its place: the whole character in the border's colour, the part's strokes over it in the text's. */
function PartTile({ group, part, info, lang }: { group: StrokeGroup; part: StrokeGroup; info?: PartInfo; lang: string }) {
  const Tile = info?.href ? "a" : "span";
  const label = partLabel(part);
  return (
    <span className="flex flex-col items-center gap-1.5">
      <Tile
        href={info?.href}
        aria-label={info?.href ? [label, info.meaning].filter(Boolean).join(": ") : undefined}
        className={cn("block size-16 rounded-md border bg-card p-1", info?.href && "transition-colors hover:bg-accent")}
      >
        <svg aria-hidden viewBox="0 0 109 109" className="size-full">
          <g fill="none" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">
            <g className="stroke-border">
              {strokesOf(group).map((d, i) => (
                <path key={i} d={d} />
              ))}
            </g>
            <g stroke="currentColor">
              {strokesOf(part).map((d, i) => (
                <path key={i} d={d} />
              ))}
            </g>
          </g>
        </svg>
      </Tile>
      <span className="flex w-20 flex-col items-center text-center text-xs leading-tight">
        <span lang={lang} className="text-base">
          {label}
        </span>
        {info?.meaning && <span className="line-clamp-2 text-muted-foreground">{info.meaning}</span>}
        {part.radical && <span className="text-muted-foreground">radical</span>}
      </span>
    </span>
  );
}

/**
 * The parts a character is built from, as a row of tiles that wraps, whatever their positions in it: the row takes the
 * least space. Each tile shows the part's strokes inside the whole character. Nothing when the character has no parts.
 */
export function PartMap({
  group,
  parts = {},
  lang = "ja",
  className,
}: {
  group: StrokeGroup;
  /** By part text: what it means and where its page is. */
  parts?: Record<string, PartInfo>;
  lang?: string;
  className?: string;
}) {
  if (group.parts.length === 0) return null;
  return (
    <ul aria-label={`Parts of ${group.element}`} className={cn("flex w-fit max-w-full flex-wrap items-start justify-center gap-3", className)}>
      {partsOf(group).map((part, i) => (
        <li key={i}>
          <PartTile group={group} part={part} info={part.element ? parts[part.element] : undefined} lang={lang} />
        </li>
      ))}
    </ul>
  );
}
