// Each kanji's place among a language's kanji, by one rule for the web app's kanji pages and the build's sentence
// ratings. A kanji's weight sums the counts of wordfreq's spellings that hold it, each spelling once at its
// own value and the kanji once per time the spelling holds it. A kanji no counted spelling holds, such as 玳, whose one
// word 玳瑁 counts as タイマイ, sums the list frequencies of the words written with it, with a listed level or the default
// for a word outside the frequency lists. Each word counts once and a form marked search-only, outdated or rare
// doesn't count. A kanji no word is written with ranks last. 々, which repeats the kanji before it, isn't a kanji here.
import { wordRating, zipfOfLevels, zipfOfRating, type Level } from "./difficulty.ts";

/** A spelling and a Zipf value: a counted spelling and its own value, as wordfreq's `written_form_frequency` rows give them. */
export interface CountedSpelling {
  text: string;
  zipf: number;
}

/** A word written with a kanji: the written form that holds it and its Zipf value for kanji ranking. */
export interface KanjiWord {
  kanji: string;
  text: string;
  zipf: number;
}

/** Whether a character is a kanji: of the Han script, and not 々. */
export const isKanji = (ch: string): boolean => ch !== "々" && /^\p{Script=Han}$/u.test(ch);

/** JMdict's tags that keep a spelling out of a word's count, on a written form and on a reading: search-only, outdated and rare. */
export const uncountedFormTags = { searchOnly: ["sK", "sk"], outdated: ["oK", "ok"], rare: ["rK", "rk"] } as const;

/** A language's counted spellings, each once, at the lowest value of the rows that share its key. `$1` is the language. */
export const countedSpellingsSql = `SELECT min(f.text) AS text, min(wf.value) AS value FROM written_form_frequency wf
  JOIN source s ON s.id = wf.source_id AND s.kind = 'source'
  JOIN written_form f ON f.id = wf.written_form_id
  JOIN lexeme l ON l.id = f.lexeme_id AND l.language = $1
  WHERE wf.scheme = 'zipf'
  GROUP BY wf.key`;

/**
 * Each kanji's words in a language, each once, with their list Zipf values or levels, from their forms that count.
 * `$1` is the language and `$2` the tags that keep a form out (`uncountedFormTags`).
 * `KanjiRanks` keeps those of the kanji no counted spelling holds.
 */
export const kanjiWordsSql = `SELECT c.text AS kanji, min(f.text) AS text, max(lf.value) AS zipf,
  (SELECT json_agg(json_build_object('scheme', v.scheme, 'rank', v.rank)) FROM lexeme_level v WHERE v.lexeme_id = l.id) AS levels
  FROM written_form_character wc
  JOIN character c ON c.codepoint = wc.codepoint
  JOIN written_form f ON f.id = wc.written_form_id
  JOIN lexeme l ON l.id = f.lexeme_id AND l.language = $1
  LEFT JOIN lexeme_frequency lf ON lf.lexeme_id = l.id AND lf.scheme = 'zipf' AND lf.written_form_id IS NOT NULL
  WHERE NOT EXISTS (SELECT 1 FROM written_form_tag t WHERE t.written_form_id = f.id AND t.tag = ANY($2::text[]))
  GROUP BY c.text, l.id`;

/** `kanjiWordsSql`'s parameters for a language. */
export const kanjiWordsParams = (language: string): [string, string[]] => [language, Object.values(uncountedFormTags).flat()];

type Row = Record<string, unknown>;

/** `countedSpellingsSql`'s rows as spellings. */
export const countedSpellings = (rows: Row[]): CountedSpelling[] => rows.map((r) => ({ text: String(r.text), zipf: Number(r.value) }));

const defaultZipf = zipfOfRating(wordRating(undefined));

/** `kanjiWordsSql`'s rows as words. The default gives a word outside the lists the same weight on every dataset. */
export const kanjiWords = (rows: Row[]): KanjiWord[] =>
  rows.map((r) => ({
    kanji: String(r.kanji),
    text: String(r.text),
    zipf: r.zipf == null ? zipfOfLevels((r.levels as Level[] | null) ?? []) ?? defaultZipf : Number(r.zipf),
  }));

/** Each spelling's text once, at the lowest value given for it. */
export function spellingsOnce(spellings: readonly CountedSpelling[]): Map<string, number> {
  const once = new Map<string, number>();
  for (const { text, zipf } of spellings) once.set(text, Math.min(zipf, once.get(text) ?? Infinity));
  return once;
}

/** 1 plus how many of `descending` are greater than `value`, and no more than its length. */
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

/** A kanji's place: its rank among the counted kanji, its weight in occurrences per billion words, and, for a kanji no counted spelling holds, the words that placed it. */
export interface KanjiPlace {
  rank: number;
  weight: number;
  words?: KanjiWord[];
}

/** The kanji of a language ranked by the rule above. */
export class KanjiRanks {
  /** The counted kanji and their weights, most common first, ties by codepoint. */
  readonly ranked: [kanji: string, weight: number][];
  /** The counted kanji's weights, in `ranked`'s order. */
  readonly weights: Float64Array;
  /** The sum of the counted kanji's weights. */
  readonly total: number;
  readonly #counted = new Map<string, number>();
  readonly #words = new Map<string, KanjiWord[]>();

  constructor(spellings: readonly CountedSpelling[], words: readonly KanjiWord[] = []) {
    const weights = new Map<string, number>();
    for (const [text, zipf] of spellingsOnce(spellings)) {
      for (const ch of text) if (isKanji(ch)) weights.set(ch, (weights.get(ch) ?? 0) + 10 ** zipf);
    }
    this.ranked = [...weights].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    this.weights = Float64Array.from(this.ranked.map(([, w]) => w));
    this.total = this.ranked.reduce((sum, [, w]) => sum + w, 0);
    this.ranked.forEach(([ch], i) => this.#counted.set(ch, i));
    for (const w of words) if (!weights.has(w.kanji)) (this.#words.get(w.kanji) ?? this.#words.set(w.kanji, []).get(w.kanji)!).push(w);
  }

  /** How many kanji the counted spellings hold. */
  get count(): number {
    return this.ranked.length;
  }

  /** A kanji's place, counted or placed by its words. Undefined for anything but one kanji, or when nothing is counted. */
  place(ch: string): KanjiPlace | undefined {
    const i = this.#counted.get(ch);
    if (i !== undefined) return { rank: i + 1, weight: this.weights[i]! };
    if (!isKanji(ch) || this.count === 0) return undefined;
    const words = this.#words.get(ch) ?? [];
    // The words' occurrences per billion words, each word once, placed among the counted kanji's weights, as a word's
    // estimate is placed among the counted words' values.
    const weight = words.reduce((sum, w) => sum + 10 ** w.zipf, 0);
    return { rank: rankIn(this.weights, weight), weight, words };
  }
}
