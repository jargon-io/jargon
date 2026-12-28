/** A level, 1 to 5: 1 the most common or most basic, 5 the rarest or most advanced. */
export type Level = 1 | 2 | 3 | 4 | 5;

/** The levels, from the most common. */
export const levels = [1, 2, 3, 4, 5] as const satisfies readonly Level[];

/** The levels a filter names, once each and in scale order. */
export function selectedLevels(values: readonly number[] = []): Level[] {
  return levels.filter((level) => values.includes(level));
}

/** A URL's level selection, including links whose level parameter occurs more than once. */
export function levelQuery(params: URLSearchParams): Level[] {
  return selectedLevels(params.getAll("level").flatMap((value) => value.replaceAll("\0", "").split(",").map(Number)));
}

/** Adds or removes one level and returns the selection in scale order. */
export function toggleLevel(selected: readonly Level[], level: Level): Level[] {
  return selected.includes(level) ? selected.filter((l) => l !== level) : selectedLevels([...selected, level]);
}

/** The scales a level is named on: how common a word or kanji is, or how hard a sentence or grammar point is. */
export type Scale = "frequency" | "difficulty";

/** The levels' names on each scale, from the most common or easiest. */
export const levelNames = {
  frequency: ["Core", "Common", "Occasional", "Uncommon", "Rare"],
  difficulty: ["Beginner", "Elementary", "Intermediate", "Advanced", "Expert"],
} as const satisfies Record<Scale, readonly string[]>;

export type LevelName<S extends Scale = Scale> = (typeof levelNames)[S][number];

/** The Zipf values a word's levels after the first start at: 4.5, 3.75, 3 and 2.25. */
export const levelZipfs = [4.5, 3.75, 3, 2.25] as const;

/** A Zipf value on the rating's scale. */
export const zipfRating = (zipf: number): number => 1500 + 300 * (4.5 - zipf);

/**
 * The ratings a word's, a kanji's and a grammar point's levels after the first start at: 1,500, 1,725, 1,950 and 2,175.
 * A rating on a cut goes to the rarer level, so JLPT N1, which rates 1,950, is level 4, N2 3, N3 2, and N4 and N5 1,
 * and a word at Zipf 4.50 is common.
 */
export const levelCuts = levelZipfs.map(zipfRating);

/** A rating's level on `cuts`. */
const cutLevel = (rating: number, cuts: readonly number[]): Level => (cuts.filter((cut) => rating >= cut).length + 1) as Level;

/** A word's, a kanji's or a grammar point's level, by its rating. */
export const ratingLevel = (rating: number): Level => cutLevel(rating, levelCuts);

/** A Zipf value's level, by its rating. */
export const zipfLevel = (zipf: number): Level => ratingLevel(zipfRating(zipf));

/** The Zipf value a rating stands for: `zipfRating` the other way. */
export const ratingZipf = (rating: number): number => 4.5 - (rating - 1500) / 300;

/** A level's name on a scale. */
export const levelName = <S extends Scale>(level: Level, scale: S): LevelName<S> => levelNames[scale][level - 1]! as LevelName<S>;
