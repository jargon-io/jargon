import { levels, type Level } from "./levels.ts";
import type { LevelStarts } from "@jargon/db";

/** The share of the drawn axis each level's band takes at least, however few sit in it. */
export const bandFloor = 0.05;

/**
 * The drawn axis for a population whose levels start at `starts`: each level's band takes `bandFloor` of the width,
 * and the rest is shared in proportion to the share of the population in it. So a level that holds 1% of the words is
 * still more than a twentieth of the block wide, and one that holds half of them takes 0.05 + 0.75 × 0.5 of it. Within a band a place
 * moves in proportion, so the curve and the marker are drawn on the same axis and the marker stays inside its band.
 * Returns the band's edges on the drawn axis, `edges`, and `at`, which takes a place on the population's axis, from 0
 * to 1, to the drawn one. A place on a start is the later band's, as a rating on a cut is. With `level`, the place is
 * held inside that level's band, so an item is drawn in the band its pills say however its rank, a rank over the
 * total, falls against the starts: the last item of a level has the next one's start as its place.
 */
export function drawnAxis(starts: LevelStarts): { edges: number[]; at: (share: number, level?: Level) => number } {
  const from = [0, ...starts, 1];
  const rest = 1 - bandFloor * levels.length;
  const edges = [0];
  for (let i = 0; i < levels.length; i++) edges.push(edges[i]! + bandFloor + rest * Math.max(0, from[i + 1]! - from[i]!));
  const at = (share: number, level?: Level) => {
    let i = 0;
    if (level !== undefined) i = level - 1;
    else while (i < levels.length - 1 && share >= from[i + 1]!) i++;
    const x = Math.min(from[i + 1]!, Math.max(from[i]!, share));
    const width = from[i + 1]! - from[i]!;
    return edges[i]! + (width > 0 ? ((x - from[i]!) / width) * (edges[i + 1]! - edges[i]!) : (edges[i + 1]! - edges[i]!) / 2);
  };
  return { edges, at };
}
