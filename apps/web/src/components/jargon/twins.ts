// Words a list heads the same: two lexemes can share a spelling, such as 病 read やまい and びょう, or the particle が
// and the conjunction が. A list that shows only the heading shows the same word twice, so each twin carries what tells
// it apart.

/** What a list knows of a word: its heading, and what can tell it from another with the same one. */
export interface Twinnable {
  text: string;
  reading?: string;
  gloss?: string;
}

/** What tells a word apart from the words in its list headed the same: its reading, its first gloss, or both. */
export interface TwinMark {
  reading?: string;
  gloss?: string;
}

/**
 * Each word's mark among its list: its reading when no twin reads it the same, else its first gloss when no twin
 * glosses it the same, else both when no twin has the two. Undefined for a word with no twin, which looks as it does
 * alone, and for one that nothing the list shows tells apart. A word with no reading is read as it's written.
 */
export function twinMarks(words: readonly Twinnable[]): (TwinMark | undefined)[] {
  const readingOf = (w: Twinnable) => w.reading ?? w.text;
  return words.map((w) => {
    const twins = words.filter((o) => o.text === w.text && o !== w);
    if (twins.length === 0) return undefined;
    const reading = w.reading !== undefined && w.reading !== w.text ? w.reading : undefined;
    if (reading !== undefined && !twins.some((o) => readingOf(o) === reading)) return { reading };
    if (w.gloss && !twins.some((o) => o.gloss === w.gloss)) return { gloss: w.gloss };
    if (reading !== undefined && w.gloss && !twins.some((o) => readingOf(o) === reading && o.gloss === w.gloss)) return { reading, gloss: w.gloss };
    return undefined;
  });
}

/** A mark as one line: `びょう`, `disease`, or `びょう: disease`. */
export const markText = (mark: TwinMark) => [mark.reading, mark.gloss].filter(Boolean).join(": ");
/** How many pairs of words in a list share a heading, and how many of those no reading or gloss tells apart. */
export function twinPairs(words: readonly Twinnable[]): { pairs: number; untold: number } {
  let pairs = 0;
  let untold = 0;
  words.forEach((a, i) => {
    for (const b of words.slice(i + 1)) {
      if (a.text !== b.text) continue;
      pairs++;
      if ((a.reading ?? a.text) === (b.reading ?? b.text) && a.gloss === b.gloss) untold++;
    }
  });
  return { pairs, untold };
}
