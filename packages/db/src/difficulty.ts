// How hard a word, a grammar point and a sentence are, as one rating on the Elo scale. A learner of rating R knows an
// item of rating D with the chance 1 / (1 + 10^((D - R) / 400)), as a player beats an opponent. A sentence's rating is
// the R at which the learner knows every word and grammar point in it with an even chance: the product of the items'
// chances is 1/2. One item rates the sentence at the item's rating, and each item more raises it, so two words of
// one rating make a harder sentence than one. `finishDataset` rates every lexeme, grammar point and tokenized
// sentence with these functions.
import { usedSpellings } from "./frequency.ts";

/** The Elo scale's spread: 400 points is ten to one odds. */
const scale = 400;

/** The rating of a word at Zipf `pivot`, the middle of the scale. */
const base = 1500;
const pivot = 4.5;

/**
 * Rating points per Zipf unit: ten times rarer is this much harder. At 300, は (Zipf 7.4) rates 630, and a learner of
 * 1200 knows it with a 96% chance; 食べる (Zipf 5.1) rates 1320 and 咀嚼 (Zipf 2.5) 2100.
 */
const perZipf = 300;

/** The Zipf a word with no frequency counts as when it has no level either: rarer than almost every counted word. */
const unknownZipf = 1.5;

/**
 * The Zipf a level stands for, by scheme and rank, for a word with no frequency and for a grammar point: JLPT N5
 * (rank 1) is as hard as a word at Zipf 6, and each level after it 0.75 rarer, to N1 at 3.
 */
const levelZipf: Record<string, (rank: number) => number> = {
  jlpt: (rank) => 6 - 0.75 * (rank - 1),
};

/** A level in a named scheme, as `lexeme_level` and `grammar_point_level` hold it. */
export interface Level {
  scheme: string;
  rank: number;
}

/** The Zipf the easiest of `levels` stands for, or undefined when no scheme has a mapping. */
function zipfOfLevels(levels: readonly Level[]): number | undefined {
  const values = levels.flatMap((l) => (levelZipf[l.scheme] ? [levelZipf[l.scheme]!(l.rank)] : []));
  return values.length > 0 ? Math.max(...values) : undefined;
}

const fromZipf = (zipf: number) => base + perZipf * (pivot - zipf);

/** The Zipf value a rating stands for: a word's rating the other way. */
export const zipfOfRating = (rating: number): number => pivot - (rating - base) / perZipf;

/**
 * A kanji's rating, on the words' scale, from its rank among a language's kanji (`kanji-ranks.ts`): the 160th most
 * common rates as a word at Zipf 4.5 does, and each 2.5-fold rank after it 0.75 Zipf rarer, so the levels start at
 * ranks 160, 400, 1,000 and 2,500. Undefined for no rank: a character that isn't a kanji.
 */
export function characterRating(rank: number | undefined): number | undefined {
  if (rank === undefined) return undefined;
  return fromZipf(pivot - (0.75 * Math.log(Math.max(1, rank) / 160)) / Math.log(2.5));
}

/**
 * A word's rating: from its Zipf value, how often it turns up in text, which every language with frequencies shares.
 * A word with none takes the Zipf of its easiest level, and a word with neither counts as rare.
 */
export function wordRating(zipf: number | undefined, levels: readonly Level[] = []): number {
  return fromZipf(zipf ?? zipfOfLevels(levels) ?? unknownZipf);
}

/** Fewest uses in the dataset's sentences that give a word a Zipf of its own: below it, a count says little. */
export const corpusMinimum = 5;

/** A fallback Zipf from the word's share of the dataset's tokens, above the minimum use count. */
export function corpusZipf(uses: number, total: number): number | undefined {
  if (uses < corpusMinimum || total <= 0) return undefined;
  return Math.log10((uses / total) * 1e9);
}

/** A grammar point's rating, from its easiest level, or undefined when it has none a scheme maps. */
export function grammarRating(levels: readonly Level[]): number | undefined {
  const zipf = zipfOfLevels(levels);
  return zipf === undefined ? undefined : fromZipf(zipf);
}

/** The chance a learner of rating `learner` knows an item of rating `item`. */
export function knows(learner: number, item: number): number {
  return 1 / (1 + 10 ** ((item - learner) / scale));
}

/**
 * The rating of a sentence made of items of the ratings given: the learner rating at which knowing all of them has an
 * even chance, to the nearest tenth of a point. Undefined for no items. The product of the chances rises with the
 * learner's rating, so a bisection finds it. It lies between the hardest item's rating and that plus the spread a
 * sentence of that many items of that rating adds.
 */
export function sentenceRating(items: readonly number[]): number | undefined {
  if (items.length === 0) return undefined;
  const hardest = Math.max(...items);
  // n items of the hardest rating need R - D = 400 log10(1 / (2^(1/n) - 1)) for an even chance.
  let low = hardest;
  let high = hardest + scale * Math.log10(1 / (2 ** (1 / items.length) - 1)) + 1;
  const logHalf = Math.log(0.5);
  while (high - low > 0.05) {
    const mid = (low + high) / 2;
    let log = 0;
    for (const item of items) log += Math.log(knows(mid, item));
    if (log < logHalf) low = mid;
    else high = mid;
  }
  return Math.round(((low + high) / 2) * 10) / 10;
}

/**
 * Where a sentence's levels after the first start, on the rating's scale: the one definition of the cuts. Finishing
 * writes them into the dataset (`sentence_level`) and cuts each sentence's level from them (`sentence_rating.level`),
 * and the web app and the scripts read the level from there. A rating on a cut goes to the harder level.
 */
export const sentenceCuts = [1800, 2000, 2200, 2400] as const;

/** A rating's level, 1 to 5, on `cuts`, the ratings levels 2 to 5 start at. */
export const cutLevel = (rating: number, cuts: readonly number[]): number => cuts.filter((cut) => rating >= cut).length + 1;

/** Whether `text` is written in kana alone: hiragana, katakana and the long vowel mark. */
export const isKana = (text: string): boolean => /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.test(text);

/**
 * The rating of a word's use written in kana, `surface`, as it sits in a sentence, from `spellings`: the word's kana
 * spellings, each with wordfreq's count of that spelling across every word that shares it, as a Zipf value, where
 * wordfreq counted it. The use spells the spellings that share the longest start with it (`usedSpellings`), and rates as
 * the commonest of those with a count. A reader of かかっ sees かかる, one of the commonest verbs, whichever word it
 * links to: 架かる alone rates 2,064, and かかる 1,374. Undefined when the use isn't kana, or spells no spelling with a
 * count: the use then rates as its word does.
 */
export function kanaUseRating(surface: string, spellings: readonly { text: string; zipf?: number }[]): number | undefined {
  if (!isKana(surface)) return undefined;
  const counts = usedSpellings(surface, spellings.map((s) => s.text)).flatMap((i) => (spellings[i]!.zipf === undefined ? [] : [spellings[i]!.zipf!]));
  return counts.length > 0 ? wordRating(Math.max(...counts)) : undefined;
}
