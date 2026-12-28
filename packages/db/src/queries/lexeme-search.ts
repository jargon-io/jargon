import { spellingKey } from "../frequency.ts";
import { searchText } from "../search.ts";
import { characterTexts } from "./character.ts";
import type { QueryContext } from "./context.ts";
import { frequencyStats } from "./frequency-stats.ts";
import { characterRating, characterSearchRating } from "./ranking.ts";
import { hiraganaToKatakana, katakanaToHiragana, romajiToHiragana } from "./romaji.ts";
import type { RouteMatches } from "./search-matches.ts";
import { queryCharacters } from "./search-matches.ts";
import { glossHead, han, kanaOnly, phrasePattern, prefixEnd, str } from "./shared.ts";
import type { CrowdedKind, TextMatch } from "./types.ts";
import { crowdedKinds } from "./types.ts";

// JMdict tags that make a word dated for search's ranking: a rare, outdated, irregular or search-only spelling
// or kana, and an archaic, obsolete or rare first sense.
export const datedFormTags = "'rK', 'oK', 'sK', 'iK'";

export const datedReadingTags = "'rk', 'ok', 'sk', 'ik'";

export const datedSenseTags = "'arch', 'obs', 'rare'";

/**
 * Lexemes with a written form or reading equal to the query or starting with it, with a gloss that is the query
 * ("eat", "to eat") or holds it as a word or phrase, or, for a query in romaji, a reading equal to or starting with
 * the kana it spells: "taberu" finds たべる (`romajiToHiragana`). Each lexeme takes its strongest match, and a gloss
 * in an earlier sense beats the same match in a later one. Past `limit`, the strongest matches are kept, the
 * easiest first by rating, and each kind of lexeme keeps its own `limit`, so the names a query matches by the
 * hundreds leave its words in.
 *
 * Words that share a counted spelling share its Zipf value, so an exact match on one carries the word's place among
 * them, the one a reader most likely means first (`spelling_rank` in `packages/db/src/finish.ts`): where their
 * scores tie, ます lists the polite ending before 鱒.
 *
 * wordfreq counts a verb's stem as the noun it spells, so 飲み outcounts 飲む. When both match the same way, the verb
 * takes the noun's rating when that's easier, and the noun sorts after it. See `stem_verb` in
 * `packages/db/src/finish.ts`.
 */
export async function wordMatches(ctx: QueryContext, q: string, limit: number): Promise<RouteMatches> {
  const lower = q.toLowerCase();
  const hiragana = romajiToHiragana(q);
  const kana = hiragana === undefined ? [] : [...new Set([hiragana, hiraganaToKatakana(hiragana)])];
  const romaji = kana
    .map((_, i) => {
      const [text, end] = [`$${6 + 2 * i}`, `$${7 + 2 * i}`];
      return `
         UNION ALL
         SELECT lexeme_id, CASE WHEN text = ${text} THEN 2 ELSE 4 END, 'romaji', 0, NULL, NULL::int, id
         FROM reading WHERE text >= ${text} AND text < ${end}`;
    })
    .join("");
  const rows = await ctx.all(
    // The tier orders matches as `textStrength` does: an exact spelling or reading, an exact gloss, an exact romaji
    // reading, a longer spelling or reading, a longer romaji reading, a gloss that holds the query.
    `WITH matched AS MATERIALIZED (
       SELECT DISTINCT ON (lexeme_id) lexeme_id, tier, route, sense, matched, form_id, reading_id
       FROM (
         SELECT lexeme_id, CASE WHEN text = $1 THEN 0 ELSE 3 END AS tier, 'spelling' AS route, 0 AS sense,
           NULL::text AS matched, id AS form_id, NULL::int AS reading_id
         FROM written_form WHERE text >= $1 AND text < $2
         UNION ALL
         SELECT lexeme_id, CASE WHEN text = $1 THEN 0 ELSE 3 END, 'reading', 0, NULL, NULL::int, id
         FROM reading WHERE text >= $1 AND text < $2
         UNION ALL
         SELECT s.lexeme_id, CASE WHEN ${glossHead("g.text")} IN ($3, 'to ' || $3) THEN 1 ELSE 5 END, 'gloss', s.position, g.text, NULL::int, NULL::int
         FROM gloss g JOIN sense s ON s.id = g.sense_id
         WHERE g.tsv @@ phraseto_tsquery('simple', $4)${romaji}
       ) m
       ORDER BY lexeme_id, tier, sense, route
     ),
     -- An exact match on a spelling the word counted takes the word's place among the words that count it
     -- (spelling_rank): the spelling is the query, or the kana its romaji spells.
     best AS MATERIALIZED (
       SELECT m.*, l.kind, r.rating, coalesce(sr.nth, 1) AS place FROM matched m JOIN lexeme l ON l.id = m.lexeme_id
       LEFT JOIN lexeme_rating r USING (lexeme_id)
       LEFT JOIN spelling_rank sr ON sr.lexeme_id = m.lexeme_id AND m.tier IN (0, 2)
         AND sr.key = CASE WHEN m.route = 'romaji' THEN (SELECT lower(normalize(text, NFKC)) FROM reading WHERE id = m.reading_id) ELSE $${6 + 2 * kana.length} END
     ),
     -- Nouns spelled like the stem of a verb that matched as well, the same way.
     -- The materialized steps fix the join order: nouns to their verbs by ID, then the verbs
     -- that matched. Joined on (tier, sense), which thousands of gloss matches share, the join
     -- is quadratic: 1.9 s for "same".
     noun_verbs AS MATERIALIZED (
       SELECT b.lexeme_id AS noun_id, sv.verb_id, b.rating AS noun_rating, b.tier, b.sense FROM best b
       JOIN stem_verb sv ON sv.lexeme_id = b.lexeme_id
     ),
     candidate_pairs AS MATERIALIZED (
       SELECT n.noun_id, n.verb_id, n.noun_rating, v.tier, v.route, v.sense FROM noun_verbs n
       JOIN best v ON v.lexeme_id = n.verb_id AND v.tier = n.tier AND v.sense = n.sense
     ),
     pairs AS (
       -- A gloss match counts only when the verb's matching sense is a verb.
       SELECT noun_id, verb_id, noun_rating FROM candidate_pairs v
       WHERE v.route <> 'gloss' OR EXISTS (
         SELECT 1 FROM sense s JOIN sense_tag t ON t.sense_id = s.id AND t.kind = 'pos'
         WHERE s.lexeme_id = v.verb_id AND s.position = v.sense AND (t.tag LIKE 'v1%' OR t.tag LIKE 'v5%'))
     ),
     stems AS (
       SELECT lexeme_id, max(stem) AS stem, min(noun_rating) AS noun_rating FROM (
         SELECT noun_id AS lexeme_id, 1 AS stem, NULL::real AS noun_rating FROM pairs
         UNION ALL
         SELECT verb_id, 0, noun_rating FROM pairs
       ) p GROUP BY lexeme_id
     ),
     eased AS (
       SELECT b.lexeme_id, b.kind, b.route, b.tier, b.sense, b.matched, b.form_id, b.reading_id, b.place, coalesce(s.stem, 0) AS stem,
         least(s.noun_rating, b.rating) AS rating
       FROM best b LEFT JOIN stems s USING (lexeme_id)
     ),
     kept AS (
       SELECT * FROM (
         SELECT e.*, row_number() OVER (PARTITION BY e.kind ORDER BY e.tier, e.sense, e.rating NULLS LAST, e.place, e.stem, e.lexeme_id) AS nth
         FROM eased e
       ) n WHERE n.nth <= $5
     )
     SELECT k.*,
       -- A spelling or reading JMdict marks rare, outdated, irregular or for search only.
       (EXISTS (SELECT 1 FROM written_form_tag t WHERE t.written_form_id = k.form_id AND t.tag IN (${datedFormTags}))
         OR EXISTS (SELECT 1 FROM reading_tag t WHERE t.reading_id = k.reading_id AND t.tag IN (${datedReadingTags}))) AS dated_form
     FROM kept k
     ORDER BY k.tier, k.sense, k.rating NULLS LAST, k.place, k.stem, k.lexeme_id`,
    q,
    prefixEnd(q),
    lower,
    searchText(q),
    limit,
    ...kana.flatMap((k) => [k, prefixEnd(k)]),
    spellingKey(q),
  );
  const ids = rows.map((r) => Number(r.lexeme_id));
  const facts = await wordFacts(ctx, ids);
  const how = (tier: number) => (tier <= 2 ? "exact" : tier === 5 ? "contains" : "prefix");
  return {
    candidates: rows.map((r) => {
      const id = Number(r.lexeme_id);
      const fact = facts.get(id);
      const route = str(r.route) as TextMatch["route"];
      const sense = Number(r.sense);
      // Of a stem and its verb, the noun is a hair harder, so the verb lists first.
      const rating = r.rating == null ? undefined : Number(r.rating) + Number(r.stem);
      return {
        kind: "word" as const,
        id,
        features: {
          text: { route, how: how(Number(r.tier)), ...(route === "gloss" ? { position: sense, text: str(r.matched) } : {}) },
          ...(rating === undefined ? {} : { rating }),
          ...(fact?.level === undefined ? {} : { level: fact.level }),
          common: fact?.common ?? false,
          sentences: fact?.sentences ?? 0,
          dated: Boolean(r.dated_form) || (fact?.dated ?? false),
          ...(Number(r.place) > 1 ? { place: Number(r.place) } : {}),
        },
        ...(fact?.rating === undefined ? {} : { ownRating: fact.rating }),
        ...(crowdedKinds.some((k) => k === r.kind) ? { crowded: r.kind as CrowdedKind } : {}),
      };
    }),
  };
}

// Each lexeme's rating, its easiest level's rank, its common flag, how many sentences list it, and whether its first
// sense is archaic, obsolete or rare.
export async function wordFacts(ctx: QueryContext, ids: number[]): Promise<Map<number, { kind: "name" | "word"; rating?: number; level?: number; common: boolean; sentences: number; dated: boolean }>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.all(
    `SELECT ids.value AS id, l.kind, r.rating, (SELECT min(rank) FROM lexeme_level v WHERE v.lexeme_id = ids.value) AS level,
       EXISTS (SELECT 1 FROM lexeme_frequency f WHERE f.lexeme_id = ids.value AND f.scheme = 'common') AS common,
       coalesce((SELECT sentences FROM lexeme_sentence_summary c WHERE c.lexeme_id = ids.value), 0) AS sentences,
       EXISTS (SELECT 1 FROM sense_tag t WHERE t.kind = 'misc' AND t.tag IN (${datedSenseTags})
         AND t.sense_id = (SELECT id FROM sense WHERE lexeme_id = ids.value ORDER BY position LIMIT 1)) AS dated
     FROM unnest($1::int[]) AS ids(value) JOIN lexeme l ON l.id = ids.value LEFT JOIN lexeme_rating r ON r.lexeme_id = ids.value`,
    ids,
  );
  return new Map(
    rows.map((r) => [
      Number(r.id),
      {
        kind: r.kind === "name" ? "name" as const : "word" as const,
        ...(r.rating == null ? {} : { rating: Number(r.rating) }),
        ...(r.level == null ? {} : { level: Number(r.level) }),
        common: Boolean(r.common),
        sentences: Number(r.sentences),
        dated: Boolean(r.dated),
      },
    ]),
  );
}

/**
 * Characters: the query itself, when it's one character with a page; the kanji in a query of up to
 * `queryCharacters` characters; a character whose English meaning is the query or holds it as a word or phrase;
 * and a character with an on or kun reading equal to the query, or to the kana it spells in romaji, without
 * KANJIDIC2's okurigana dot and affix dash: たべる finds 食 by た.べる.
 */
export async function characterMatches(ctx: QueryContext, q: string, limit: number): Promise<RouteMatches> {
  const chars = [...q];
  const texts = chars.length === 1 ? [q] : chars.length <= queryCharacters ? [...new Set(chars.filter((c) => han.test(c)))] : [];
  const hiragana = han.test(q) ? undefined : (romajiToHiragana(q) ?? (kanaOnly.test(q) ? katakanaToHiragana(q) : undefined));
  const kana = hiragana === undefined ? [] : [...new Set([hiragana, hiraganaToKatakana(hiragana)])];
  const english = /^[\x20-\x7e]+$/.test(q) && /[a-z]/i.test(q);
  const rows = await ctx.all(
    `SELECT codepoint, route, how, matched, position FROM (
       SELECT DISTINCT ON (codepoint) codepoint, route, how, matched, tier, position FROM (
         SELECT codepoint, 'character' AS route, CASE WHEN text = $1 THEN 'exact' ELSE 'part' END AS how, NULL::text AS matched,
           CASE WHEN text = $1 THEN 0 ELSE 4 END AS tier, 0 AS position
         FROM character WHERE text = ANY($2::text[])
         UNION ALL
         SELECT codepoint, 'meaning', CASE WHEN ${glossHead("text")} = $3 THEN 'exact' ELSE 'contains' END, text,
           CASE WHEN ${glossHead("text")} = $3 THEN 1 ELSE 3 END, position
         FROM character_meaning WHERE $4 AND gloss_language = 'en' AND lower(text) ~ $5
         UNION ALL
         SELECT codepoint, 'character-reading', 'exact', text, 2, 0
         FROM character_reading WHERE type IN ('on', 'kun') AND translate(text, '.-', '') = ANY($6::text[])
       ) m ORDER BY codepoint, tier, position
     ) b ORDER BY tier, position, codepoint LIMIT $7`,
    q,
    texts,
    q.toLowerCase(),
    english,
    english ? phrasePattern(q) : "",
    kana,
    limit,
  );
  const stats = await frequencyStats(ctx, "ja");
  const textOf = await characterTexts(ctx, rows.map((r) => Number(r.codepoint)));
  return {
    candidates: rows.map((r) => {
      const codepoint = Number(r.codepoint);
      const route = str(r.route) as TextMatch["route"];
      const frequency = stats.kanji(textOf.get(codepoint) ?? "");
      // Search ranks by the counted place alone; the row's level takes a derived one too (`queries/levels.ts`).
      const rating = characterSearchRating(frequency?.derived ? undefined : frequency?.rank);
      const level = characterRating(frequency?.rank);
      const position = Number(r.position);
      return {
        kind: "character" as const,
        id: codepoint,
        // Ranked by its search rating, and its row's level cut from its level rating.
        ...(level === undefined ? {} : { ownRating: level }),
        features: {
          text: {
            route,
            how: str(r.how) as TextMatch["how"],
            ...(r.matched == null ? {} : { text: str(r.matched) }),
            ...(route === "meaning" ? { position } : {}),
          },
          // A character no counted word is written with has no rank: it's rare.
          ...(rating === undefined ? { dated: true } : { rating }),
        },
      };
    }),
  };
}
