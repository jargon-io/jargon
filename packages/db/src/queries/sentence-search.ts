import type { QueryContext } from "./context.ts";
import { mapBatches } from "./context.ts";
import { grammarSummaries } from "./grammar.ts";
import { memo, readerMemo } from "./memo.ts";
import type { Candidate } from "./ranking.ts";
import { hiraganaToKatakana, katakanaToHiragana, romajiToHiragana } from "./romaji.ts";
import type { RouteMatches } from "./search-matches.ts";
import { distinctTranslations, strongest } from "./search-matches.ts";
import type { SentenceMatch } from "./sentence-index.ts";
import { SentenceIndex } from "./sentence-index.ts";
import { escapeRegExp, patternText, str } from "./shared.ts";
import type { TextMatch } from "./types.ts";

/**
 * Grammar points whose pattern, without its ～ and split at its alternatives, is the query or the kana it spells in
 * romaji, starts with it or holds it; or whose explanation's first sentence holds an English query as a word or
 * phrase. Patterns are few: they're read once and matched here.
 */
export async function grammarMatches(ctx: QueryContext, q: string): Promise<RouteMatches> {
  const points = await grammarSummaries(ctx);
  const hiragana = romajiToHiragana(q);
  const forms = [...new Set([q, ...(hiragana === undefined ? [] : [hiragana, hiraganaToKatakana(hiragana)])].map(patternText))].filter(Boolean);
  const english = /^[\x20-\x7e]+$/.test(q) && /[a-z]/i.test(q);
  const phrase = english ? new RegExp(`\\b${q.trim().toLowerCase().split(/\s+/).map(escapeRegExp).join("\\W+")}\\b`) : undefined;
  const candidates: Candidate[] = [];
  for (const [id, point] of points) {
    let how: TextMatch["how"] | undefined;
    for (const alternative of point.alternatives) {
      for (const form of forms) {
        if (alternative === form) how = "exact";
        else if (how !== "exact" && [...form].length >= 2 && alternative.startsWith(form)) how = "prefix";
        else if (!how && [...form].length >= 2 && alternative.includes(form)) how = "contains";
      }
    }
    const text: TextMatch | undefined = how
      ? { route: "pattern", how }
      : phrase && point.summary.summary && phrase.test(point.summary.summary.toLowerCase())
        ? { route: "explanation", how: "contains", text: point.summary.summary }
        : undefined;
    if (text) candidates.push({ kind: "grammar", id, features: { text, ...(point.rating === undefined ? {} : { rating: point.rating }) } });
  }
  return { candidates };
}

/** The text of each sentence named, by its ID. */
export async function sentenceTexts(ctx: QueryContext, ids: number[]): Promise<Map<number, string>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.all("SELECT id, text FROM sentence WHERE id = ANY($1::int[])", ids);
  return new Map(rows.map((r) => [Number(r.id), str(r.text)]));
}

/**
 * Sentences whose text is the query, give or take its closing punctuation, or holds it, for a query in Japanese or
 * in romaji, which matches the kana it spells in the text and then in the sentence's reading; and sentences with an English translation that is the query or holds
 * it as whole words (`SentenceIndex`). Past `limit`, whole matches are kept first, then the easiest by rating.
 * Sentences with the same text count once, as do those whose matched translations read the same (`translationKey`).
 */
export async function sentenceMatches(ctx: QueryContext, q: string, limit: number): Promise<RouteMatches> {
  const english = /^[\x20-\x7e]+$/.test(q) && /[a-z]/i.test(q);
  const hiragana = english ? romajiToHiragana(q) : undefined;
  // One kana of romaji, such as "a" or "no", is in most sentences: it matches no sentence by its text.
  const japanese = english ? (hiragana && [...hiragana].length >= 2 ? hiragana : undefined) : q;
  const index = await sentenceIndex(ctx);
  // Romaji also finds a sentence that writes its kana in kanji, by the sentence's reading: "nekogo" finds 猫語.
  const inText =
    japanese === undefined ? [] : english ? strongest([...index.find(japanese, limit), ...index.findReading(japanese, limit)], limit) : index.find(japanese, limit);
  const found = english ? index.findTranslation(q, limit) : [];
  // The index keeps no translation's text: the ones that matched are read.
  const texts = await sentenceTexts(ctx, found.map((m) => m.translationId!));
  const inTranslation = found.map((m) => ({ ...m, translation: texts.get(m.translationId!) }));
  const toCandidates = (matches: (SentenceMatch & { translation?: string })[], route: "sentence" | "translation") =>
    distinctTranslations(matches, (m) => m.translation).map(
      (m): Candidate => ({
        kind: "sentence",
        id: m.id,
        features: {
          text: { route, how: m.exact ? "exact" : "contains", ...(m.translation === undefined ? {} : { text: m.translation }) },
          ...(m.rating === undefined ? {} : { rating: m.rating }),
        },
        ...(m.level === undefined ? {} : { level: m.level }),
      }),
    );
  return { candidates: [...toCandidates(inText, "sentence"), ...toCandidates(inTranslation, "translation")] };
}

/**
 * The Japanese sentences with a translation that a page shows (none of `sentence_hidden`), their readings (each
 * token's reading, or its surface where it has none) and their English translations, for search to find text in.
 * Read once.
 */
export const sentenceIndex = readerMemo((ctx: QueryContext) => memo(() =>
  SentenceIndex.from(
    mapBatches(
      // Easiest first, as the index keeps them, so it sorts nothing.
      ctx.batches(
        `SELECT s.id, s.text, r.rating, r.level,
                (SELECT string_agg(COALESCE(k.reading, k.surface), '' ORDER BY k.position) FROM sentence_token k WHERE k.sentence_id = s.id) AS reading
         FROM sentence s LEFT JOIN sentence_rating r ON r.sentence_id = s.id
         WHERE s.language = 'ja' AND EXISTS (SELECT 1 FROM translation t WHERE t.sentence_id = s.id)
           AND NOT EXISTS (SELECT 1 FROM sentence_hidden h WHERE h.sentence_id = s.id)
         ORDER BY r.rating NULLS LAST, s.id`,
      ),
      (r) => ({
        id: Number(r.id),
        text: str(r.text),
        ...(r.reading == null ? {} : { reading: katakanaToHiragana(str(r.reading)) }),
        ...(r.rating == null ? {} : { rating: Number(r.rating), level: Number(r.level) }),
      }),
    ),
    mapBatches(
      ctx.batches(
        `SELECT t.sentence_id, e.id, e.text FROM translation t JOIN sentence e ON e.id = t.translation_id
         WHERE e.language = 'en' AND NOT EXISTS (SELECT 1 FROM sentence_hidden h WHERE h.sentence_id = e.id)
         ORDER BY t.sentence_id, e.id`,
      ),
      (r) => ({ sentenceId: Number(r.sentence_id), id: Number(r.id), text: str(r.text) }),
    ),
  ),
));
