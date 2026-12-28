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
