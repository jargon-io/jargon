// Five display levels for ratings and frequencies. Sentence levels are assigned by the dataset.
import { cutLevel, wordRating, zipfOfRating } from "../difficulty.ts";
import { uncountedFormTags } from "../kanji-ranks.ts";
import type { EntryForm, EntryReading } from "./types.ts";

/** A level, 1 to 5: 1 the most common or most basic, 5 the rarest or most advanced. */
export type Level = 1 | 2 | 3 | 4 | 5;

/** The levels, from the most common. */
export const levels = [1, 2, 3, 4, 5] as const satisfies readonly Level[];

/** The levels a filter names, once each and in scale order. */
export function selectedLevels(values: readonly number[] = []): Level[] {
  return levels.filter((level) => values.includes(level));
}

/** A URL's level selection, including links whose level parameter occurs more than once. */
export const levelZipfs = [4.5, 3.75, 3, 2.25] as const;

/** A Zipf value on the rating's scale. */
export const zipfRating = (zipf: number): number => wordRating(zipf);

/**
 * The ratings a word's, a kanji's and a grammar point's levels after the first start at: 1,500, 1,725, 1,950 and 2,175.
 * A rating on a cut goes to the rarer level, so JLPT N1, which rates 1,950, is level 4, N2 3, N3 2, and N4 and N5 1,
 * and a word at Zipf 4.50 is common.
 */
export const levelCuts = levelZipfs.map(zipfRating);

/** A word's, a kanji's or a grammar point's level, by its rating. */
export const ratingLevel = (rating: number): Level => cutLevel(rating, levelCuts) as Level;

/** A Zipf value's level, by its rating. */
export const zipfLevel = (zipf: number): Level => ratingLevel(zipfRating(zipf));

/** The Zipf value a rating stands for: `zipfRating` the other way. */
export const ratingZipf = zipfOfRating;

/**
 * A character's rating, on the words' scale, from its frequency rank among kanji: the 160th most common rates as a
 * word at Zipf 4.5 does, and each 2.5-fold rank after it 0.75 Zipf rarer, so the levels start at ranks 160, 400, 1,000
 * and 2,500. A kanji no
 * counted spelling holds takes a rank derived from its words, so only a character that isn't a kanji has none.
 * The build rates a name's kanji in a sentence by the same function (`packages/db/src/difficulty.ts`).
 */
export { characterRating } from "../difficulty.ts";

// A sense's level: its share of the word's sentences with a sense chosen, cut at 90%, 45%, 10% and 2%. It measures how
// often a word is used in that sense.
export const shareCuts = [0.9, 0.45, 0.1, 0.02] as const;

/** A share's level, 1 to 5: 1 for 90% or more, 5 for under 2%. */
export function shareLevel(share: number): Level {
  return (shareCuts.filter((cut) => share < cut).length + 1) as Level;
}

const uncounted = new Set<string>(Object.values(uncountedFormTags).flat());

/** The level of a counted written form. A kana spelling can carry tags on its reading. */
export function formLevel(
  form: Pick<EntryForm, "text" | "tags" | "zipf">,
  readings: Pick<EntryReading, "text" | "tags">[] = [],
): Level | undefined {
  const tags = [...form.tags, ...(readings.find((reading) => reading.text === form.text)?.tags ?? [])];
  if (form.zipf === undefined || tags.some((tag) => uncounted.has(tag.code))) return undefined;
  return zipfLevel(form.zipf);
}

/**
 * `items` by level, fewest dots first, ties in their order, and those with no level (`undefined`) last in theirs: a
 * word page's forms and senses, the most used first.
 */
export function byLevel<T>(items: readonly T[], level: (item: T) => number | undefined): T[] {
  return items
    .map((item, i) => ({ item, i, level: level(item) ?? Infinity }))
    .sort((a, b) => a.level - b.level || a.i - b.i)
    .map((x) => x.item);
}
