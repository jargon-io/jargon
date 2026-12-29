// How common a word or a character is: where it sits among its kind, its level, and how often it turns up in text.
import type { FrequencyRank } from "../../api.ts";
import { cn } from "../../lib/utils.ts";
import { characterRating, levelName, levels, ratingLevel, zipfLevel, type Level, type Scale } from "../../levels.ts";
import { DistributionBlock, nearerEnd, pillClasses } from "./distribution.tsx";

/**
 * What share of the kanji in text the most common kanji make up, as a line rising with rank: a few hundred cover most
 * of it. Milestones are labelled; `mark` puts a dot where one kanji sits on the line. Each point's value is its tooltip,
 * and a table holds them for screen readers.
 */
export function CoverageCurve({
  points,
  milestones = [100, 500, 1000, 2000],
  mark,
  maxRank = 3000,
  lang = "ja",
  className,
}: {
  points: readonly { rank: number; share: number }[];
  milestones?: number[];
  /** A kanji to place on the line, by its rank and its cumulative share. */
  mark?: { text: string; rank: number; share: number };
  maxRank?: number;
  lang?: string;
  className?: string;
}) {
  const w = 320;
  const h = 160;
  const pad = { left: 32, right: 12, top: 12, bottom: 22 };
  const px = (rank: number) => pad.left + (Math.min(rank, maxRank) / maxRank) * (w - pad.left - pad.right);
  const py = (share: number) => pad.top + (1 - share) * (h - pad.top - pad.bottom);
  const line = [{ rank: 0, share: 0 }, ...points.filter((p) => p.rank <= maxRank)];
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  return (
    <figure className={cn("flex flex-col gap-2", className)}>
      <svg role="img" aria-label="Share of kanji in text covered by the most common kanji, by rank" viewBox={`0 0 ${w} ${h}`} className="w-full">
        <g className="stroke-border" strokeWidth={1}>
          {[0.25, 0.5, 0.75, 1].map((s) => (
            <line key={s} x1={pad.left} x2={w - pad.right} y1={py(s)} y2={py(s)} />
          ))}
          <line x1={pad.left} x2={w - pad.right} y1={py(0)} y2={py(0)} />
        </g>
        <g className="fill-muted-foreground text-[9px]">
          {[0.5, 1].map((s) => (
            <text key={s} x={pad.left - 6} y={py(s) + 3} textAnchor="end">
              {percent(s)}
            </text>
          ))}
          {[0, 1000, 2000, 3000].filter((r) => r <= maxRank).map((r) => (
            <text key={r} x={px(r)} y={h - 6} textAnchor="middle">
              {r.toLocaleString("en")}
            </text>
          ))}
        </g>
        <polyline points={line.map((p) => `${px(p.rank)},${py(p.share)}`).join(" ")} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
        {points
          .filter((p) => milestones.includes(p.rank))
          .map((p) => (
            <g key={p.rank}>
              <title>{`The ${p.rank.toLocaleString("en")} most common kanji: ${percent(p.share)} of kanji in text`}</title>
              <circle cx={px(p.rank)} cy={py(p.share)} r={4} className="fill-background" stroke="currentColor" strokeWidth={2} />
              <text x={px(p.rank)} y={py(p.share) + 16} textAnchor="middle" className="fill-foreground text-[10px] font-medium">
                {percent(p.share)}
              </text>
            </g>
          ))}
        {mark && (
          <g>
            <title>{`${mark.text}: #${mark.rank.toLocaleString("en")}, ${percent(mark.share)}`}</title>
            <circle cx={px(mark.rank)} cy={py(mark.share)} r={5} className="fill-foreground stroke-background" strokeWidth={2} />
            <text x={px(mark.rank) + 9} y={py(mark.share) + 4} lang={lang} className="fill-foreground text-[11px] font-medium">
              {mark.text}
            </text>
          </g>
        )}
      </svg>
      <table className="sr-only">
        <thead>
          <tr>
            <th>Most common kanji</th>
            <th>Share of kanji in text</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.rank}>
              <td>{p.rank}</td>
              <td>{percent(p.share)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

// Shades for a share bar's parts, darkest first: the text's colour, then lighter tokens.
const shades = ["bg-foreground", "bg-muted-foreground", "bg-border"];

/** Parts of a whole as one bar, largest first, each labelled under its stretch with its share. */
export function ShareBar({ parts, label, className }: { parts: readonly { label: string; share: number }[]; label: string; className?: string }) {
  const sorted = [...parts].sort((a, b) => b.share - a.share);
  return (
    <figure aria-label={label} className={cn("flex flex-col gap-2", className)}>
      <div className="flex h-3 gap-0.5">
        {sorted.map((p, i) => (
          <span key={p.label} title={`${p.label}: ${Math.round(p.share * 100)}%`} className={cn("h-full first:rounded-l-full last:rounded-r-full", shades[i % shades.length])} style={{ width: `${p.share * 100}%` }} />
        ))}
      </div>
      <dl className="flex gap-0.5 text-xs">
        {sorted.map((p) => (
          <div key={p.label} className="flex min-w-0 flex-col" style={{ width: `${p.share * 100}%` }}>
            <dt className="truncate text-muted-foreground">{p.label}</dt>
            <dd className="font-medium tabular-nums">{Math.round(p.share * 100)}%</dd>
          </div>
        ))}
      </dl>
    </figure>
  );
}

/** "once every 1,200 words", rounded to two significant figures. */
function onceEvery(perMillion: number, noun: string): string {
  if (perMillion <= 0) return `less than once per million ${noun}`;
  const every = 1e6 / perMillion;
  if (every < 1.5) return `about once in every ${noun.replace(/s$/, "")}`;
  const rounded = Number(every.toPrecision(2));
  return `about once every ${rounded.toLocaleString("en")} ${noun}`;
}

/**
 * A node's level as five dots, filled from the left up to its own, with its level's name in its label: "Common,
 * level 2 of 5: about once every 60,000 words". A word with a Zipf value says how often it turns up; a node with a
 * rating, that rating. A word's, a kanji's and a grammar point's rating is cut on the words' cuts. A sentence's level is
 * the dataset's, cut at its language's cuts (`sentence_rating.level`), and comes as `level`: a sentence without one shows
 * as unrated. `scale` names the level by how common or how hard: a word or kanji how common, a sentence or grammar
 * point how hard. The rows of every list, search's results and a sentence's outline show it.
 */
export function LevelDots({
  rating,
  zipf,
  level: given,
  kind = "word",
  className,
}: {
  rating?: number;
  zipf?: number;
  /** A sentence's level, 1 to 5, as the dataset cuts it. */
  level?: number;
  kind?: RatedKind;
  className?: string;
}) {
  if ((rating === undefined && zipf === undefined) || (kind === "sentence" && given === undefined)) {
    return (
      <span className={cn(dotsWidth, "shrink-0", className)}>
        <span className="sr-only">Unrated</span>
      </span>
    );
  }
  const level = zipf !== undefined ? zipfLevel(zipf) : kind === "sentence" ? (given as Level) : ratingLevel(rating!);
  const detail = zipf === undefined ? `rating ${Math.round(rating!).toLocaleString("en")}` : onceEvery(10 ** (zipf - 3), "words");
  return <Dots level={level} label={`${levelName(level, kindScale[kind])}, level ${level} of ${levels.length}: ${detail}`} className={className} />;
}

/** The kinds of node with a rating. */
export type RatedKind = "word" | "character" | "grammar" | "sentence";

/** The scale each kind's level is named on. */
export const kindScale: Record<RatedKind, Scale> = { word: "frequency", character: "frequency", grammar: "difficulty", sentence: "difficulty" };

/**
 * The width of five dots and their gaps: 6 px dots and 2 px gaps at the default type size, each dot as wide as the
 * others. A level's place without dots takes it too, so rows line up.
 */
export const dotsWidth = "w-9.5";

/**
 * Five dots, `level` of them filled from the left, all lit in the hue of the level itself (a level-3 node's three
 * dots are all level 3's), with `label` on hover and for a screen reader unless nearby text gives the level:
 * a node's level (`LevelDots`), a written form's, or a sense's share of
 * its word's sentences (`shareLevel`). In a row they sit at its top right, level with its first line, however many
 * lines the row wraps to.
 */
export function Dots({ level, label, decorative, className }: {
  level: Level;
  label: string;
  decorative?: boolean;
  className?: string;
}) {
  return (
    <span
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative}
      title={label}
      className={cn("mt-3.5 flex shrink-0 gap-0.5 self-start", dotsWidth, className)}
    >
      {levels.map((step) => (
        <span key={step} className={cn("size-1.5 rounded-full", step <= level ? pillClasses[level - 1] : "bg-border")} />
      ))}
    </span>
  );
}

/** In a row's level's place, why it has none: `Search only`, `No sentences`, in small muted text. */
export function LevelNote({ children }: { children: string }) {
  return <span className="mt-2.5 self-start text-xs whitespace-nowrap text-muted-foreground">{children}</span>;
}

/**
 * How common a word or kanji is, for a well: where it sits among its kind, counted from the most common, under a curve
 * of how much of running text the words or kanji at each place account for: tall at the common end, with a long tail.
 * Its heights are fifth roots of those shares. The pills are its level: a word's from its Zipf value, a kanji's from
 * its rank (`characterRating`), as search's rows and a sentence's underlines and dots have it. A place derived where no
 * count covers the node shows the same.
 */
export function FrequencyPanel({ frequency, noun, className }: { frequency: FrequencyRank; noun: "words" | "kanji"; className?: string }) {
  const share = frequency.rank / frequency.total;
  const end = nearerEnd(share);
  const estimated = frequency.derived?.from === "estimate" ? " (estimate)" : "";
  // A word always has a value: its own or the one its rating stands for.
  const level = noun === "words" ? zipfLevel(frequency.value!) : ratingLevel(characterRating(frequency.rank)!);
  return (
    <DistributionBlock
      distribution={frequency.distribution}
      share={share}
      scale="root"
      level={level}
      names="frequency"
      label={`Among the ${end.far ? "rarest" : "most common"} ${end.within} of ${noun}${estimated}`}
      className={className}
    />
  );
}
