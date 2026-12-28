// Where a word, a kanji or a sentence sits among its kind. The axis is its place among them, from the common, or easy,
// end at the left: a curve of how much sits at each place, a marker at the item's, and the item's level as five pills
// under it, filled up to and including its own, each in its level's hue, those below its own dimmed. Over the curve,
// one line at the left says the share the item is within, counted from the end it's nearer: "Among the most common 16%
// of kanji". Under the active pill, its level's name, and the end pills' names too, so the reader sees which way the
// scale runs. Each name is centred on
// its pill, and moved in only as far as it must to stay inside the block. Faint lines on the curve mark where each
// level starts.
import { useId } from "react";
import type { Distribution } from "../../api.ts";
import { drawnAxis } from "../../distribution.ts";
import { levelName, levels, type Level, type Scale } from "../../levels.ts";
import { cn } from "../../lib/utils.ts";

const round = (n: number) => Math.round(n * 100) / 100;

// Each level's hue (`--level-1` to `--level-5` in `styles.css`), for its lit pill and its stretch of the curve. A row's
// level dots light all their steps in the one hue of the node's level (`Dots`).
export const pillClasses = ["bg-level-1", "bg-level-2", "bg-level-3", "bg-level-4", "bg-level-5"] as const;
const tintClasses = ["fill-level-1", "fill-level-2", "fill-level-3", "fill-level-4", "fill-level-5"] as const;
// A band's tint under the curve. The pills and bands below the item's own level are dimmed to `belowOpacity` of their
// strength, so its own reads first.
const tintOpacity = 0.4;
const belowOpacity = 0.75;

/**
 * The spacers either side of the name under pill `l`, which centre the name on its pill and keep it inside the block.
 * Both grow alike, and the one on the far side of the block's middle starts as wide as twice the pill's centre's
 * distance from it, so the name's centre is on the pill's. A name too wide for that shrinks the wide spacer, and the
 * near one, which starts at nothing, holds its edge on the block's. Five pills with `gap-1` between have their centres
 * (40% + 0.1rem) × (3 − l) from the middle: a fifth of the block less a fifth of the 1rem of gaps, a pill and a gap.
 */
export function nameSpacers(l: Level): { before: string; after: string } {
  const twice = (k: number) => (k === 0 ? "0px" : `calc((40% + 0.1rem) * ${k})`);
  const off = 3 - l;
  return { before: twice(Math.max(0, -off)), after: twice(Math.max(0, off)) };
}

/**
 * The share an item is within, counted from the common end, rounded up so it holds: 0.1%, 0.4%, 10%, 91%. Under 1% it
 * keeps a decimal, and it's never less than 0.1%.
 */
export function within(share: number): string {
  const p = share * 100 - 1e-9;
  if (p < 1) return `${Math.max(0.1, Math.ceil(p * 10) / 10).toFixed(1)}%`;
  return `${Math.min(100, Math.ceil(p))}%`;
}

/**
 * The end an item at `share` is nearer, and the share it's within counted from that end. At or under half it's the
 * common, or easy, end and the share as it is; over half it's the far end and the rest, so a hard sentence is in the
 * hardest 12% and not the easiest 88%.
 */
export function nearerEnd(share: number): { far: boolean; within: string } {
  const far = share > 0.5;
  return { far, within: within(far ? 1 - share : share) };
}

// The curve's box, in the SVG's units. The SVG stretches to the block's width, and its strokes don't scale.
const w = 100;
const h = 40;

/**
 * A distribution block: the population's curve with a marker at the item, over five pills that fill the block's width.
 * The block starts at the left with common, easy content and runs to the right into rare, hard content. The item sits
 * at `share` among its kind. The pills are its `level`, the one scale every page states how common or how hard a node
 * is on (`src/levels.ts`): its level's pill and those left of it are filled, each in its own level's hue, so a core
 * word fills one and a rare word five, and those below the item's own are dimmed. The level's name is under
 * its pill, by the `names` scale, and the end pills' names are under theirs unless the active pill is next to one.
 * `label` is over the curve, from its left edge, wrapping on a narrow block: the share the item is within, counted from
 * the end it's nearer, "Among the most common 16% of kanji". No number sits over the marker, since the stretched axis
 * draws it off its share.
 *
 * The curve's axis is the population's, bent so every level shows (`drawnAxis`): each level's band is at least a twentieth
 * of the block wide and shares the rest in proportion to how many sit in it, `distribution.levels`. The curve and the
 * marker are drawn on that axis, so the marker sits inside its band, faint lines mark where each band starts, and the
 * bands from the first up to the item's are tinted in their levels' hues, lightly, under the curve, those below the
 * item's more lightly. A distribution with no `levels` is drawn on the population's axis as it is.
 *
 * The curve's height at a place is how much sits there, `distribution.density`, from none at the foot to the most at
 * the top. On the `root` scale the height is the fifth root of that: the words at the common end account for about
 * 160,000 times the text of those at the rare end, which a linear height draws as one spike and a flat line, and a log
 * one as a straight slope with no foot. The fifth root keeps the left tall and the tail long, thin and above none.
 * `label` is the figure's caption and its tooltip. With no `level` the pills are empty.
 */
export function DistributionBlock({
  distribution,
  share,
  scale = "linear",
  level,
  names,
  label,
  className,
}: {
  distribution?: Distribution;
  /** The item's place among its kind from the common, or easy, end, from 0 to 1: its rank over how many there are. */
  share?: number;
  /** How a height follows its density: as it is, or as its fifth root, for shares of text that fall across decades. */
  scale?: "linear" | "root";
  /** The item's level, which the pills fill up to. */
  level?: Level;
  /** The scale the pills' names are on: how common, or how hard. */
  names: Scale;
  /** The line over the curve: "Among the most common 16% of kanji". */
  label: string;
  className?: string;
}) {
  const at = distribution ? share : undefined;
  const curve = distribution && distribution.density.length > 1 ? distribution.density : undefined;
  const height = (v: number) => (scale === "root" ? Math.max(0, v) ** 0.2 : Math.max(0, v));
  const most = curve ? Math.max(...curve.map(height)) : 0;
  const y = (v: number) => h - (most > 0 ? (height(v) / most) * (h - 2) : 0);
  const axis = distribution?.levels ? drawnAxis(distribution.levels) : undefined;
  const x = (place: number, held?: Level) => round((axis ? axis.at(place, held) : place) * w);
  // Each density is its stretch's, drawn at the stretch's middle, and the ends' run out to the block's edges.
  const line = curve && [`0,${round(y(curve[0]!))}`, ...curve.map((v, i) => `${x((i + 0.5) / curve.length)},${round(y(v))}`), `${w},${round(y(curve.at(-1)!))}`].join(" ");
  // The marker is held inside its level's band: an item last in its level has the next level's start as its place.
  const markerAt = at === undefined ? undefined : x(at, level);
  const left = markerAt === undefined ? undefined : `${markerAt}%`;
  // The bands from the first level up to the item's, each tinted in its level's hue, under the curve only.
  const bands = axis && level !== undefined ? levels.slice(0, level).map((l) => ({ level: l, below: l < level, from: axis.edges[l - 1]! * w, to: axis.edges[l]! * w })) : [];
  const clip = `curve-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  // The pills named under them: the item's own, and each end's unless the item's is next to it.
  const named = levels.filter((l) => l === level || (l === 1 && level !== 2) || (l === levels.length && level !== levels.length - 1));
  return (
    <figure title={label} className={cn("flex flex-col gap-1.5", className)}>
      <figcaption className="text-xs text-muted-foreground">{label}</figcaption>
      <div aria-hidden className="relative">
        <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="block h-10 w-full">
          {line ? (
            <>
              <polygon points={`0,${h} ${line} ${w},${h}`} className="fill-border" />
              {bands.length > 0 && (
                <>
                  <clipPath id={clip}>
                    <polygon points={`0,${h} ${line} ${w},${h}`} />
                  </clipPath>
                  {bands.map((band) => (
                    <rect key={band.level} x={round(band.from)} width={round(band.to - band.from)} y={0} height={h} clipPath={`url(#${clip})`} fillOpacity={band.below ? tintOpacity * belowOpacity : tintOpacity} className={tintClasses[band.level - 1]} />
                  ))}
                </>
              )}
              {axis?.edges.slice(1, -1).map((edge, i) => (
                <line key={i} x1={round(edge * w)} x2={round(edge * w)} y1={0} y2={h} strokeWidth={1} strokeDasharray="2 2" vectorEffect="non-scaling-stroke" className="stroke-muted-foreground/40" />
              ))}
              <polyline points={line} fill="none" strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" className="stroke-muted-foreground" />
            </>
          ) : (
            <line x1={0} x2={w} y1={h - 0.5} y2={h - 0.5} strokeWidth={1} vectorEffect="non-scaling-stroke" className="stroke-border" />
          )}
        </svg>
        {at !== undefined && <span className="absolute top-0 bottom-0 w-0.5 -translate-x-1/2 rounded-full bg-foreground" style={{ left }} />}
      </div>
      <span
        role="img"
        aria-label={level === undefined ? "No level" : `${levelName(level, names)}, level ${level} of ${levels.length}`}
        className="grid w-full grid-cols-5 gap-1"
      >
        {levels.map((l) => (
          <span key={l} title={levelName(l, names)} className={cn("h-2 rounded-full", level !== undefined && l <= level ? pillClasses[l - 1] : "bg-border")} style={level !== undefined && l < level ? { opacity: belowOpacity } : undefined} />
        ))}
      </span>
      <div aria-hidden className="grid w-full text-xs text-muted-foreground">
        {named.map((l) => (
          <div key={l} className="col-start-1 row-start-1 flex">
            <span className="grow" style={{ flexBasis: nameSpacers(l).before }} />
            <span className={cn("shrink-0 whitespace-nowrap", l === level && "font-medium text-foreground")}>{levelName(l, names)}</span>
            <span className="grow" style={{ flexBasis: nameSpacers(l).after }} />
          </div>
        ))}
      </div>
    </figure>
  );
}
