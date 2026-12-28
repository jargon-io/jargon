// The curve a distribution block draws, and where an item sits under it. The block's axis is the item's place among
// its kind, counted from the common, or easy, end: a word in the most common 10% sits 10% across. The curve's height at
// a place is how much sits there: for words and kanji the share of running text the ones at that place account for, tall
// at the left and falling to a long tail, and for sentences how many are about as hard as the one at that place. The
// five pills are the item's level (`queries/levels.ts`), and the curve marks where each level starts along the axis.
import { levels, type Level } from "./levels.ts";

/** How many places a curve is given at: each hundredth of the axis. */
export const places = 100;

const significant = (n: number) => Number(n.toPrecision(3));

/**
 * The share of the summed `weights` that each of `n` equal stretches of the ranks holds, first to last: with a word's
 * occurrences from the most common word's down, the share of running text each hundredth of the words accounts for. An
 * item across a boundary gives each side its part, so the shares sum to 1 however few items there are.
 */
export function shares(weights: ArrayLike<number>, n = places): number[] {
  const size = weights.length;
  if (size === 0) return [];
  let total = 0;
  for (let k = 0; k < size; k++) total += weights[k]!;
  if (total <= 0) return [];
  return Array.from({ length: n }, (_, i) => {
    const from = (i * size) / n;
    const to = ((i + 1) * size) / n;
    let sum = 0;
    for (let k = Math.floor(from); k < size && k < to; k++) sum += weights[k]! * (Math.min(to, k + 1) - Math.max(from, k));
    return significant(sum / total);
  });
}

/**
 * How crowded a population is around the value at the middle of each of `n` equal stretches of its ranks: the share of
 * it within `window` of that value, either side. `counts` are its distinct values, ascending, with how many hold each.
 * `window` is a fortieth of the spread from the 1st percentile's value to the 99th's when it isn't given, and at least 1.
 */
export function crowding(counts: readonly (readonly [value: number, count: number])[], n = places, window?: number): number[] {
  const values = counts.map(([v]) => v);
  // before[k]: how many sit under the k-th value.
  const before = [0];
  for (const [, c] of counts) before.push(before.at(-1)! + c);
  const total = before.at(-1)!;
  if (total <= 0) return [];
  // The first index whose value is at least `v`, or over it with `strict`.
  const index = (v: number, strict = false) => {
    let lo = 0;
    let hi = values.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (values[mid]! < v || (strict && values[mid] === v)) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  // The value at a share of the way through the population.
  const at = (share: number) => {
    const rank = Math.min(total - 1, Math.floor(share * total));
    let lo = 0;
    let hi = values.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (before[mid + 1]! <= rank) lo = mid + 1;
      else hi = mid;
    }
    return values[lo]!;
  };
  const reach = window ?? Math.max(1, (at(0.99) - at(0.01)) / 40);
  return Array.from({ length: n }, (_, i) => {
    const v = at((i + 0.5) / n);
    return significant((before[index(v + reach, true)]! - before[index(v - reach)]!) / total);
  });
}

/** Where levels 2 to 5 start along an axis, from 0 to 1. */
export type LevelStarts = [number, number, number, number];

/**
 * Where levels 2 to 5 start along the axis, from 0 to 1, for a population counted from the common, or easy, end: the
 * share of it at a commoner level than each. `count` gives how many of the population are at each level.
 */
export function levelStarts(count: (level: Level) => number): LevelStarts {
  const counts = levels.map(count);
  const total = counts.reduce((sum, n) => sum + n, 0);
  let before = 0;
  return counts.slice(0, -1).map((n) => {
    before += n;
    return total > 0 ? Math.round((before / total) * 1e4) / 1e4 : 0;
  }) as LevelStarts;
}

/** The share of the drawn axis each level's band takes at least, however few sit in it. */
