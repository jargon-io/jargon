// The sentences' text, their readings and their English translations, held in memory for search to find a phrase in. Postgres has no
// index that finds text inside a Japanese sentence, and a scan of 233,000 sentences took 100 to 200 ms a query; a search
// of one joined string takes a few. It holds no object and no string for a sentence: their texts are joined into a few
// long strings, and their IDs, ratings and levels are numbers in arrays. 430,000 Japanese sentences with 753,000
// English translations took 465 MB as an object each, and take about 75 MB so. Read once when the server starts.
import { searchText } from "../search.ts";

/** A sentence a phrase was found in: whether it's the whole text, its rating and level, and the ID of the translation that matched. */
export interface SentenceMatch {
  id: number;
  exact: boolean;
  rating?: number;
  level?: number;
  translationId?: number;
}

/** One sentence as the index reads it: its `reading` is its tokens' readings joined, in hiragana. */
export interface IndexedSentence {
  id: number;
  text: string;
  reading?: string;
  rating?: number;
  level?: number;
}

/** One English translation of a sentence: `id` is the translation's own sentence. */
export interface IndexedTranslation {
  sentenceId: number;
  id: number;
  text: string;
}

/** Rows as they're read, some at a time. */
export type Batches<T> = Iterable<T[]> | AsyncIterable<T[]>;

// A Japanese sentence without the punctuation that closes it, and the spaces around it.
const trimEnd = (text: string) => text.trim().replace(/[。．.！!？?」』）)\s]+$/u, "");

/** Lets the requests waiting be answered: the index is built while the server serves. */
const breathe = () => new Promise<void>((done) => setImmediate(done));

/** Things done between two breaths: about 5 ms of them. */
const stride = 8192;

/** Calls `each` with 0 to `count`, with a breath every `stride`. */
async function paced(count: number, each: (index: number) => void): Promise<void> {
  for (let i = 0; i < count; i++) {
    if (i % stride === stride - 1) await breathe();
    each(i);
  }
}

/** Texts a string of `Joined` holds: a string with one character outside Latin-1 takes two bytes for each of its characters. */
const joinedTexts = 16_384;

/** Texts joined into strings, to search with `indexOf`, and where each starts. */
class Joined {
  readonly #parts: { text: string; starts: Int32Array }[] = [];
  // A text with a newline, as it was: its place in the joined string holds a space for each.
  readonly #broken = new Map<number, string>();

  private constructor() {}

  /** `count` texts, each read by `text`. */
  static async of(count: number, text: (index: number) => string): Promise<Joined> {
    const joined = new Joined();
    for (let from = 0; from < count; from += joinedTexts) {
      await breathe();
      joined.#add(from, Array.from({ length: Math.min(joinedTexts, count - from) }, (_, i) => text(from + i)));
    }
    return joined;
  }

  #add(from: number, part: string[]): void {
    const starts = new Int32Array(part.length + 1);
    let at = 0;
    part.forEach((t, i) => {
      if (t.includes("\n")) this.#broken.set(from + i, t);
      starts[i] = at;
      at += t.length + 1;
    });
    starts[part.length] = at;
    this.#parts.push({ text: part.map((t) => t.replaceAll("\n", " ")).join("\n"), starts });
  }

  /** The text at `index`, as it was given. */
  text(index: number): string {
    const broken = this.#broken.get(index);
    if (broken !== undefined) return broken;
    const { text, starts } = this.#parts[Math.floor(index / joinedTexts)]!;
    const i = index % joinedTexts;
    return text.slice(starts[i]!, starts[i + 1]! - 1);
  }

  /** The index of each text that holds `phrase`, once each, in order: the first `max`. */
  find(phrase: string, max: number): number[] {
    const found: number[] = [];
    if (!phrase || phrase.includes("\n")) return found;
    for (let p = 0; p < this.#parts.length && found.length < max; p++) {
      const { text, starts } = this.#parts[p]!;
      const last = starts.length - 2;
      let at = text.indexOf(phrase);
      while (at !== -1 && found.length < max) {
        // The last start at or before `at`.
        let lo = 0;
        let hi = last;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (starts[mid]! <= at) lo = mid;
          else hi = mid - 1;
        }
        found.push(p * joinedTexts + lo);
        if (lo >= last) break;
        at = text.indexOf(phrase, starts[lo + 1]);
      }
    }
    return found;
  }
}

function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/**
 * Which of `count` things have a key, without holding the keys: a hash table of their indexes, each checked against
 * the key it's asked for by `keyOf`, which reads it again.
 */
class Keyed {
  readonly #heads: Int32Array;
  readonly #next: Int32Array;
  readonly #keyOf: (index: number) => string | undefined;

  private constructor(count: number, keyOf: (index: number) => string | undefined) {
    this.#heads = new Int32Array(2 ** Math.ceil(Math.log2(Math.max(2, count * 2)))).fill(-1);
    this.#next = new Int32Array(count).fill(-1);
    this.#keyOf = keyOf;
  }

  /** The things 0 to `count` by `keyOf`; one with no key is left out. */
  static async of(count: number, keyOf: (index: number) => string | undefined): Promise<Keyed> {
    const keyed = new Keyed(count, keyOf);
    const mask = keyed.#heads.length - 1;
    await paced(count, (i) => {
      const key = keyOf(i);
      if (key === undefined) return;
      const slot = hash(key) & mask;
      keyed.#next[i] = keyed.#heads[slot]!;
      keyed.#heads[slot] = i;
    });
    return keyed;
  }

  /** The indexes with `key`, in order. */
  get(key: string): number[] {
    const found: number[] = [];
    for (let i = this.#heads[hash(key) & (this.#heads.length - 1)]!; i !== -1; i = this.#next[i]!) if (this.#keyOf(i) === key) found.push(i);
    // Each was put before the ones under it.
    return found.reverse();
  }
}

/** Easiest first by rating, unrated last, then by ID. */
const easiest = (a: { id: number; rating?: number }, b: { id: number; rating?: number }) =>
  (a.rating ?? Infinity) - (b.rating ?? Infinity) || a.id - b.id;

/**
 * The sentences easiest first, so the first matches of a phrase are the easiest and a search stops at its limit: の is
 * in most of them.
 */
export class SentenceIndex {
  // A sentence is its place among them, easiest first. A rating it doesn't have is NaN, and a level 0.
  readonly #ids: Int32Array;
  readonly #ratings: Float64Array;
  readonly #levels: Int8Array;
  readonly #texts: Joined;
  // A sentence with no reading has "".
  readonly #readings: Joined;
  readonly #byText: Keyed;
  readonly #byWhole: Keyed;
  readonly #byWholeReading: Keyed;
  // A translation is its place among them, in its sentence's order: its sentence, its own ID, and its words between spaces.
  readonly #translationOf: Int32Array;
  readonly #translationIds: Int32Array;
  readonly #words: Joined;
  readonly #byWords: Keyed;

  private constructor(parts: {
    ids: Int32Array;
    ratings: Float64Array;
    levels: Int8Array;
    texts: Joined;
    readings: Joined;
    byText: Keyed;
    byWhole: Keyed;
    byWholeReading: Keyed;
    translationOf: Int32Array;
    translationIds: Int32Array;
    words: Joined;
    byWords: Keyed;
  }) {
    this.#ids = parts.ids;
    this.#ratings = parts.ratings;
    this.#levels = parts.levels;
    this.#texts = parts.texts;
    this.#readings = parts.readings;
    this.#byText = parts.byText;
    this.#byWhole = parts.byWhole;
    this.#byWholeReading = parts.byWholeReading;
    this.#translationOf = parts.translationOf;
    this.#translationIds = parts.translationIds;
    this.#words = parts.words;
    this.#byWords = parts.byWords;
  }

  /**
   * Indexes `sentences`, one per text: of sentences with the same text, the easiest. `translations` are the sentences'
   * English translations; one of a sentence left out goes to the sentence kept with its text. Both are read some rows
   * at a time, and the rows aren't kept.
   */
  static async from(sentences: Batches<IndexedSentence>, translations: Batches<IndexedTranslation>): Promise<SentenceIndex> {
    let all: IndexedSentence[] = [];
    let sorted = true;
    for await (const batch of sentences) {
      for (const s of batch) {
        if (all.length > 0 && easiest(all.at(-1)!, s) > 0) sorted = false;
        all.push(s);
      }
    }
    // The dictionary reads them easiest first, so the sort is skipped.
    if (!sorted) all = [...all].sort(easiest);
    const first = new Map<string, number>();
    // Each sentence given, by its ID, to the place of the one kept with its text.
    const keptOf = new Map<number, number>();
    let kept: IndexedSentence[] = [];
    await paced(all.length, (i) => {
      const s = all[i]!;
      let at = first.get(s.text);
      if (at === undefined) {
        at = kept.length;
        first.set(s.text, at);
        kept.push(s);
      }
      keptOf.set(s.id, at);
    });
    all = [];
    first.clear();
    const count = kept.length;
    const ids = new Int32Array(count);
    const ratings = new Float64Array(count);
    const levels = new Int8Array(count);
    await paced(count, (i) => {
      ids[i] = kept[i]!.id;
      ratings[i] = kept[i]!.rating ?? NaN;
      levels[i] = kept[i]!.level ?? 0;
    });
    const texts = await Joined.of(count, (i) => kept[i]!.text);
    const readings = await Joined.of(count, (i) => kept[i]!.reading ?? "");
    kept = [];
    const byText = await Keyed.of(count, (i) => texts.text(i));
    const byWhole = await Keyed.of(count, (i) => trimEnd(texts.text(i)));
    const byWholeReading = await Keyed.of(count, (i) => {
      const reading = readings.text(i);
      return reading ? trimEnd(reading) : undefined;
    });

    const of: number[] = [];
    const translationId: number[] = [];
    const spaced: string[] = [];
    for await (const batch of translations) {
      for (const t of batch) {
        const sentence = keptOf.get(t.sentenceId);
        if (sentence === undefined) continue;
        of.push(sentence);
        translationId.push(t.id);
        // Each translation as its words between spaces, so a phrase of whole words is found by ` phrase `.
        spaced.push(` ${searchText(t.text)} `);
      }
      await breathe();
    }
    keptOf.clear();
    // In their sentences' order, those of one sentence as they came: a place for each sentence's, counted first.
    const starts = new Int32Array(count + 1);
    for (const sentence of of) starts[sentence + 1]!++;
    for (let i = 0; i < count; i++) starts[i + 1]! += starts[i]!;
    const translationOf = new Int32Array(of.length);
    const translationIds = new Int32Array(of.length);
    const ordered = new Array<string>(of.length);
    await paced(of.length, (i) => {
      const at = starts[of[i]!]!++;
      translationOf[at] = of[i]!;
      translationIds[at] = translationId[i]!;
      ordered[at] = spaced[i]!;
    });
    spaced.length = 0;
    const words = await Joined.of(ordered.length, (i) => ordered[i]!);
    ordered.length = 0;
    const byWords = await Keyed.of(translationOf.length, (i) => words.text(i).slice(1, -1));
    return new SentenceIndex({ ids, ratings, levels, texts, readings, byText, byWhole, byWholeReading, translationOf, translationIds, words, byWords });
  }

  /** The sentence at a place's rating and level, when it has them. */
  #rated(at: number): { rating?: number; level?: number } {
    const rating = this.#ratings[at]!;
    const level = this.#levels[at]!;
    return { ...(Number.isNaN(rating) ? {} : { rating }), ...(level === 0 ? {} : { level }) };
  }

  /** The ID of the sentence it keeps for `text`, or undefined when it holds none. */
  idOf(text: string): number | undefined {
    return this.sentenceOf(text)?.id;
  }

  /** The sentence it keeps for a text, with its rating and level, as `idOf` names it. */
  sentenceOf(text: string): IndexedSentence | undefined {
    const [at] = this.#byText.get(text);
    if (at === undefined) return undefined;
    const reading = this.#readings.text(at);
    return { id: this.#ids[at]!, text, ...(reading ? { reading } : {}), ...this.#rated(at) };
  }

  /** How many sentences it holds, one per text. */
  get size(): number {
    return this.#ids.length;
  }

  /**
   * Sentences whose text is `phrase`, give or take the punctuation that closes it, first, then those that hold it,
   * easiest first: the first `limit`.
   */
  find(phrase: string, limit: number): SentenceMatch[] {
    return this.#find(phrase, limit, this.#byWhole, this.#texts);
  }

  /**
   * Sentences whose reading is the hiragana `kana`, give or take the punctuation that closes it, first, then those
   * whose reading holds it, easiest first: the first `limit`. "ねこご" finds 猫語が少し分かります。.
   */
  findReading(kana: string, limit: number): SentenceMatch[] {
    return this.#find(kana, limit, this.#byWholeReading, this.#readings);
  }

  #find(phrase: string, limit: number, byWhole: Keyed, joined: Joined): SentenceMatch[] {
    // A pasted sentence finds the same words with any closing punctuation, or none.
    const whole = trimEnd(phrase);
    const match = (at: number, exact: boolean): SentenceMatch => ({ id: this.#ids[at]!, exact, ...this.#rated(at) });
    const exact = byWhole.get(whole).slice(0, limit);
    const seen = new Set(exact);
    const holding = joined.find(whole || phrase, limit + exact.length).filter((at) => !seen.has(at));
    return [...exact.map((at) => match(at, true)), ...holding.map((at) => match(at, false))].slice(0, limit);
  }

  /**
   * Sentences with an English translation that is `phrase` or holds it as whole words, compared as `searchText` makes
   * them: "eat" is in "I eat fish." and not in "great". Whole matches first, then the easiest, each sentence once, by
   * its first translation that matched, named by its ID: the first `limit`.
   */
  findTranslation(phrase: string, limit: number): SentenceMatch[] {
    const words = searchText(phrase);
    if (!words) return [];
    const best = new Map<number, SentenceMatch>();
    const add = (i: number, exact: boolean) => {
      const sentence = this.#translationOf[i]!;
      if (best.has(sentence) || best.size >= limit) return;
      best.set(sentence, { id: this.#ids[sentence]!, exact, translationId: this.#translationIds[i]!, ...this.#rated(sentence) });
    };
    for (const i of this.#byWords.get(words)) add(i, true);
    // A sentence has a few translations: enough of them for `limit` sentences.
    for (const i of this.#words.find(` ${words} `, (limit + best.size) * 4)) add(i, false);
    return [...best.values()];
  }
}
