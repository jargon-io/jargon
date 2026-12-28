import { countedSpellings, countedSpellingsSql, kanjiWords, kanjiWordsSql, kanjiWordsParams as rankParams } from "../kanji-ranks.ts";
import type { QueryContext } from "./context.ts";
import { memoBy, readerMemo } from "./memo.ts";
import { FrequencyStats } from "./stats.ts";

/**
 * Frequency stats for `language`, built once: word ranks from every counted word's Zipf value, and kanji ranks, kanji
 * coverage and script shares from every counted spelling, each once with its own value: a source's row, not a
 * word's share. Spellings wordfreq normalizes to one key, as Ｔシャツ and Tシャツ, count once. An estimate names no
 * spelling, so the join on the counted spelling leaves it out: a word with one takes its place among the counted words.
 */
export function frequencyStats(ctx: QueryContext, language: string): Promise<FrequencyStats> {
  return cachedStats(ctx, language);
}

// A language with no frequencies isn't kept, so a request can't grow the cache with made-up names.
export const cachedStats = readerMemo((ctx: QueryContext) => memoBy(
  (language: string) =>
    Promise.all([
      ctx.all(
        `SELECT DISTINCT ON (lf.lexeme_id) f.text, lf.value FROM lexeme_frequency lf
         JOIN written_form f ON f.id = lf.written_form_id
         JOIN lexeme l ON l.id = lf.lexeme_id AND l.language = $1
         WHERE lf.scheme = 'zipf' ORDER BY lf.lexeme_id, lf.value DESC, lf.source_id`,
        language,
      ),
      ctx.all(countedSpellingsSql, language),
      ctx.all(kanjiWordsSql, ...rankParams(language)),
    ]).then(([words, spellings, held]) => new FrequencyStats(countedSpellings(words), countedSpellings(spellings), kanjiWords(held))),
  { keep: (stats) => stats.wordCount > 0 },
));
