// Frequency stats derived from the dataset's word frequencies: each word's rank, each kanji's rank and share of written
// kanji, how far the most common kanji go, and what share of text each script makes up. Words rank by their Zipf
// values, each word's share of its spellings' counts. The kanji and script figures sum the counted spellings instead,
// each once with wordfreq's own value, so a spelling several words count, such as ます for the polite ending and for 鱒,
// adds its count once. The kanji rank by `KanjiRanks` (`packages/db/src/kanji-ranks.ts`), the rule the build rates a
// name's kanji in a sentence by.
import { KanjiRanks, isKanji, spellingsOnce, type CountedSpelling, type KanjiWord } from "../kanji-ranks.ts";
import { levelStarts, shares } from "./distribution.ts";
import { characterRating, ratingLevel, zipfLevel, type Level } from "./levels.ts";
import type { CharacterFrequency, Distribution, FrequencyRank, LevelBasis } from "./types.ts";

/** A spelling and a Zipf value: a word's counted spelling and its value, as `lexeme_frequency` gives them, or a counted spelling and its own, as wordfreq's `written_form_frequency` rows do. */
export type CountedWord = CountedSpelling;
export type { KanjiWord };

/** How many of a kanji's words a derived place names. */
const namedWords = 3;

/** The ranks the coverage curve is given at. */
export const coverageRanks = [1, 2, 5, 10, 20, 50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 2500, 3000, 4000, 5000];

/** The Zipf value from which a word counts as in common use: once per million words or more often. */
export const commonZipf = 3;

const hiragana = /\p{Script=Hiragana}/u;
const katakana = /\p{Script=Katakana}/u;

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

/** How many of `descending` are at least `value`. */
function atLeast(descending: Float64Array, value: number): number {
  let lo = 0;
  let hi = descending.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (descending[mid]! >= value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** 1 plus how many of `descending` are greater than `value`. */
function rankIn(descending: Float64Array, value: number): number {
  let lo = 0;
  let hi = descending.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (descending[mid]! > value) lo = mid + 1;
    else hi = mid;
  }
  // A value below every one ranks last: an estimate isn't one of the values.
  return Math.min(lo + 1, descending.length);
}

/** How many of `items` are at each level. */
function tally<T>(items: ArrayLike<T>, level: (item: T) => Level): (level: Level) => number {
  const counts = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < items.length; i++) counts[level(items[i]!)]!++;
  return (l) => counts[l]!;
}

export class FrequencyStats {
  readonly #zipfs: Float64Array;
  readonly #words: Distribution;
  readonly #kanji = new Map<string, CharacterFrequency>();
  readonly #weights: Float64Array;
  readonly #total: number;
  readonly #cumulative: number[];
  readonly #kanjiDistribution: Distribution;
  readonly #ranks: KanjiRanks;
  readonly #derived = new Map<string, CharacterFrequency>();
  readonly kanjiCount: number;
  readonly coverage: { rank: number; share: number }[];
  readonly scripts: { script: string; share: number }[];
  readonly productive: { text: string; words: number }[];
  /** The kanji by rank, most common first. */
  readonly kanjiByRank: string[];

  /**
   * `spellings` are the counted spellings, each with its own value. Without them, each word's spelling counts once, at
   * the lowest value of the words that share it. `kanjiWords` are the words written with each kanji, one row a kanji
   * and word, which place a kanji no counted spelling holds.
   */
  constructor(words: CountedWord[], spellings: CountedWord[] = words, kanjiWords: KanjiWord[] = []) {
    this.#zipfs = Float64Array.from(words.map((w) => w.zipf)).sort().reverse();
    // The words' curve: the share of the words' occurrences that each hundredth of them accounts for, from the most
    // common down. Zipf is log10 of occurrences per billion words.
    this.#words = { density: shares(this.#zipfs.map((zipf) => 10 ** zipf)), levels: levelStarts(tally(this.#zipfs, zipfLevel)) };
    const ranks = (this.#ranks = new KanjiRanks(spellings, kanjiWords));
    const { ranked, total } = ranks;
    const common = new Map<string, number>();
    const scripts = { Hiragana: 0, Katakana: 0, Kanji: 0 };
    for (const [text, zipf] of spellingsOnce(spellings)) {
      const perBillion = 10 ** zipf;
      for (const ch of text) {
        if (isKanji(ch)) scripts.Kanji += perBillion;
        else if (hiragana.test(ch)) scripts.Hiragana += perBillion;
        else if (katakana.test(ch)) scripts.Katakana += perBillion;
      }
    }
    // The kanji in the most common words, counted per word.
    const counted = new Set(ranked.map(([ch]) => ch));
    for (const { text, zipf } of words) {
      if (zipf >= commonZipf) for (const ch of new Set(text)) if (counted.has(ch)) common.set(ch, (common.get(ch) ?? 0) + 1);
    }
    const values = ranked.map(([, w]) => Math.log10((w / total) * 1e6));
    this.kanjiCount = ranked.length;
    this.kanjiByRank = ranked.map(([ch]) => ch);
    // The kanji's curve: the share of written kanji that each hundredth of the kanji accounts for, from the most common down.
    const distribution: Distribution = {
      density: shares(ranked.map(([, w]) => w)),
      levels: levelStarts(tally(ranked.map((_, i) => i + 1), (rank) => ratingLevel(characterRating(rank)!))),
    };
    this.#weights = ranks.weights;
    this.#total = total;
    this.#kanjiDistribution = distribution;
    let running = 0;
    const cumulative: number[] = (this.#cumulative = []);
    ranked.forEach(([ch, w], i) => {
      running += w;
      cumulative.push(running / total);
      this.#kanji.set(ch, {
        value: round(values[i]!, 3),
        rank: i + 1,
        total: ranked.length,
        perMillion: round((w / total) * 1e6, 3),
        moreCommonThan: round((ranked.length - i - 1) / ranked.length, 4),
        coverage: round(running / total, 4),
        distribution,
      });
    });
    this.coverage = coverageRanks.filter((r) => r <= cumulative.length).map((rank) => ({ rank, share: round(cumulative[rank - 1]!, 4) }));
    const all = Object.values(scripts).reduce((sum, w) => sum + w, 0);
    this.scripts = all === 0 ? [] : Object.entries(scripts).map(([script, w]) => ({ script, share: round(w / all, 3) }));
    this.productive = [...common].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 12).map(([text, n]) => ({ text, words: n }));
  }

  /** How many words have a Zipf value. */
  get wordCount(): number {
    return this.#zipfs.length;
  }

  /** A word's rank by its Zipf value among every word with one. */
  word(zipf: number): FrequencyRank {
    return {
      value: zipf,
      rank: rankIn(this.#zipfs, zipf),
      total: this.#zipfs.length,
      // Zipf is log10 of occurrences per billion words.
      perMillion: round(10 ** (zipf - 3), 4),
      moreCommonThan: this.wordCount === 0 ? 0 : round((this.wordCount - atLeast(this.#zipfs, zipf)) / this.wordCount, 4),
      distribution: this.#words,
    };
  }

  /**
   * A kanji's frequency: its own, from the counted spellings that hold it, or one derived from its words, which says so
   * (`derived`). A kanji no word is written with ranks last. Undefined for anything but a kanji, for 々, or when nothing
   * is counted.
   */
  kanji(text: string): CharacterFrequency | undefined {
    const counted = this.#kanji.get(text);
    if (counted) return counted;
    const cached = this.#derived.get(text);
    if (cached) return cached;
    const place = this.#ranks.place(text);
    if (!place) return undefined;
    const { rank, weight } = place;
    const words = place.words ?? [];
    const derived: LevelBasis =
      words.length === 0
        ? { from: "unwritten" }
        : { from: "words", words: [...words].sort((a, b) => b.zipf - a.zipf || (a.text < b.text ? -1 : 1)).slice(0, namedWords).map(({ text, zipf }) => ({ text, zipf })), total: words.length };
    const frequency: CharacterFrequency = {
      ...(weight > 0 ? { value: round(Math.log10((weight / this.#total) * 1e6), 3) } : {}),
      rank,
      total: this.kanjiCount,
      perMillion: round((weight / this.#total) * 1e6, 3),
      moreCommonThan: round((this.kanjiCount - atLeast(this.#weights, weight)) / this.kanjiCount, 4),
      coverage: round(this.#cumulative[rank - 1]!, 4),
      distribution: this.#kanjiDistribution,
      derived,
    };
    // Kept only for a kanji some word is written with, so a request can't grow the cache with any text it names.
    if (words.length > 0) this.#derived.set(text, frequency);
    return frequency;
  }
}
