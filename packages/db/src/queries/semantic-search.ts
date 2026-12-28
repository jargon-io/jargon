import { translationKey } from "../translations.ts";
import type { QueryContext, Row } from "./context.ts";
import { grammarSummaries } from "./grammar.ts";
import { wordFacts } from "./lexeme-search.ts";
import type { RouteMatches } from "./search-matches.ts";
import { meaningGrammar, meaningSentences, meaningWords } from "./search-matches.ts";
import { sentenceIndex } from "./sentence-search.ts";
import { linkedSentences, modelSources, translations } from "./sentence.ts";
import { str, vectorLiteral } from "./shared.ts";
import { selectSources } from "./source.ts";
import type { RelatedGrammarPoint, RelatedHit, RelatedResponse } from "./types.ts";
import { hits } from "./word.ts";

/** Lexemes a search by meaning returns at most. */
export const relatedLimit = 200;

/**
 * Senses a search by meaning takes from the HNSW index: three per lexeme asked for, from
 * `candidateSenses` up to `maxCandidateSenses`, with `hnsw.ef_search` set to the same number. On the
 * full index, 300 keep 99.8% of an exact search's top 20 lexemes, and 600 keep 98.5% of its top 200
 *.
 */
export const candidateSenses = 300;

export const maxCandidateSenses = 600;

/** Grammar points and example sentences a search by meaning returns. */
export const relatedGrammarPoints = 5;

export const relatedSentences = 10;

/** Sentences a search by meaning takes from the HNSW index. Sentences with the same text list once, so it takes more than it returns. */
export const candidateSentences = 100;

/**
 * Added to the similarity of a common or leveled word's sense. Near a query, scores bunch within a
 * few hundredths: for "things you eat with", 25 senses sit between 0.69 and 0.72, most of them rare
 * variants of 箸. The bonus lifts フォーク and スプーン above 孕み箸 and 直箸.
 */
export const commonBonus = 0.01;

/**
 * Words, grammar points and sentences near `vector` in the semantic index: the `meaningWords` lexemes with the
 * nearest senses, the `meaningGrammar` nearest grammar points and the `meaningSentences` nearest sentences, each with
 * its cosine similarity. A word keeps the glosses of its nearest sense, to say why it matched.
 */
export async function meaningMatches(ctx: QueryContext, vector: Int8Array): Promise<RouteMatches> {
  if (!ctx.semanticIndex) return { candidates: [] };
  const literal = vectorLiteral(vector, ctx.semanticIndex.dimensions);
  const [senses, sentenceRows, grammarRows] = await ctx.sql.begin(async (tx) => {
    await tx.unsafe(`SET LOCAL hnsw.ef_search = ${Math.max(candidateSenses, candidateSentences)}`);
    const nearestSenses = await tx.unsafe(
      `SELECT v.sense_id, s.lexeme_id, 1 - v.distance AS similarity FROM (
         SELECT sense_id, embedding <=> $1::halfvec AS distance FROM sense_vector
         ORDER BY embedding <=> $1::halfvec LIMIT ${candidateSenses}
       ) v JOIN sense s ON s.id = v.sense_id
       ORDER BY v.distance, v.sense_id`,
      [literal],
    );
    const nearestSentences = await tx.unsafe(
      // Ordered by distance alone, so the HNSW index answers it; the ID breaks ties after.
      `SELECT v.sentence_id, 1 - v.distance AS similarity, s.text, r.rating, r.level FROM (
         SELECT sentence_id, embedding <=> $1::halfvec AS distance FROM sentence_vector v
         WHERE EXISTS (SELECT 1 FROM translation t WHERE t.sentence_id = v.sentence_id)
           AND NOT EXISTS (SELECT 1 FROM sentence_hidden h WHERE h.sentence_id = v.sentence_id)
         ORDER BY embedding <=> $1::halfvec LIMIT ${candidateSentences}
       ) v JOIN sentence s ON s.id = v.sentence_id LEFT JOIN sentence_rating r ON r.sentence_id = v.sentence_id
       ORDER BY v.distance, v.sentence_id`,
      [literal],
    );
    const nearestGrammar = await tx.unsafe(
      `SELECT grammar_point_id, 1 - (embedding <=> $1::halfvec) AS similarity FROM grammar_point_vector
       ORDER BY embedding <=> $1::halfvec, grammar_point_id LIMIT ${meaningGrammar}`,
      [literal],
    );
    return [nearestSenses as Row[], nearestSentences as Row[], nearestGrammar as Row[]] as const;
  });
  const nearest = new Map<number, { senseId: number; similarity: number }>();
  for (const r of senses) {
    const id = Number(r.lexeme_id);
    if (!nearest.has(id)) nearest.set(id, { senseId: Number(r.sense_id), similarity: Number(r.similarity) });
    if (nearest.size === meaningWords) break;
  }
  const wordIds = [...nearest.keys()];
  // Sentences with the same text list once, as do those whose first translations read the same.
  const [facts, glosses, grammar, index] = await Promise.all([
    wordFacts(ctx, wordIds),
    ctx.all(
      `SELECT sense_id, string_agg(text, '; ' ORDER BY position) AS sense FROM gloss WHERE sense_id = ANY($1::int[]) GROUP BY sense_id`,
      [...nearest.values()].map((n) => n.senseId),
    ),
    grammarSummaries(ctx),
    sentenceIndex(ctx),
  ]);
  const senseText = new Map(glosses.map((g) => [Number(g.sense_id), str(g.sense)]));
  // Sentences with the same text count once. Those whose listed translations read the same are left to `search`,
  // which keeps the one that ranks highest.
  const texts = new Set<string>();
  const keptSentences = sentenceRows.filter((r) => !texts.has(str(r.text)) && texts.add(str(r.text))).slice(0, meaningSentences);
  const canonical = new Map(keptSentences.map((row) => [row, index.sentenceOf(str(row.text))]));
  const translated = await translations(ctx, keptSentences.map((row) => canonical.get(row)?.id ?? Number(row.sentence_id)));
  const candidates: RouteMatches["candidates"] = [
    ...wordIds.map((id) => {
      const fact = facts.get(id);
      const near = nearest.get(id)!;
      return {
        kind: "word" as const,
        id,
        meaningSense: senseText.get(near.senseId),
        ...(fact?.kind === "name" ? { crowded: "name" as const } : {}),
        features: {
          similarity: near.similarity,
          ...(fact?.rating === undefined ? {} : { rating: fact.rating }),
          ...(fact?.level === undefined ? {} : { level: fact.level }),
          common: fact?.common ?? false,
          sentences: fact?.sentences ?? 0,
          dated: fact?.dated ?? false,
        },
      };
    }),
    ...grammarRows.map((r) => {
      const rating = grammar.get(Number(r.grammar_point_id))?.rating;
      return {
        kind: "grammar" as const,
        id: Number(r.grammar_point_id),
        features: { similarity: Number(r.similarity), ...(rating === undefined ? {} : { rating }) },
      };
    }),
    ...keptSentences.map((r) => {
      // The sentence text search keeps for this text, so a sentence found both ways is one candidate, with its rating
      // and level, the ones its row shows.
      const kept = canonical.get(r);
      const id = kept?.id ?? Number(r.sentence_id);
      const translation = translated.get(id)?.[0]?.text;
      const { rating, level } = kept ?? { rating: r.rating == null ? undefined : Number(r.rating), level: r.level == null ? undefined : Number(r.level) };
      return {
        kind: "sentence" as const,
        ...(translation === undefined ? {} : { translationKey: translationKey(translation) }),
        id,
        features: { similarity: Number(r.similarity), ...(rating === undefined ? {} : { rating }) },
        ...(level === undefined ? {} : { level }),
      };
    }),
  ];
  return { candidates };
}

/**
 * The lexemes whose senses are nearest `vector` in the semantic index, nearest first, each once,
 * with the glosses of its nearest sense, then the nearest grammar points and example sentences.
 * `vector` is the query's `int8` embedding.
 */
export async function searchRelated(ctx: QueryContext, query: string, vector: Int8Array, limit = relatedLimit): Promise<RelatedResponse> {
  if (!ctx.semanticIndex) return { query, available: false, hits: [], grammar: [], sentences: [], sources: [] };
  const literal = vectorLiteral(vector, ctx.semanticIndex.dimensions);
  const shown = Number.isFinite(limit) ? Math.min(relatedLimit, Math.max(0, Math.floor(limit))) : relatedLimit;
  const wanted = Math.min(maxCandidateSenses, Math.max(candidateSenses, shown * 3));
  // The index scan reads `hnsw.ef_search` for how many candidates to keep. `SET LOCAL` lasts the transaction.
  const [senses, sentenceIds] = await ctx.sql.begin(async (tx) => {
    await tx.unsafe(`SET LOCAL hnsw.ef_search = ${Math.max(wanted, candidateSentences)}`);
    // The nearest senses by cosine, then the bonus: the index orders by distance alone.
    const nearestSenses = await tx.unsafe(
      `SELECT v.sense_id, s.lexeme_id, 1 - v.distance + CASE WHEN v.common THEN ${commonBonus} ELSE 0 END AS score
       FROM (
         SELECT sense_id, common, embedding <=> $1::halfvec AS distance FROM sense_vector
         ORDER BY embedding <=> $1::halfvec LIMIT ${wanted}
       ) v JOIN sense s ON s.id = v.sense_id
       ORDER BY score DESC, v.sense_id`,
      [literal],
    );
    const nearestSentences = await tx.unsafe(
      `SELECT v.sentence_id FROM sentence_vector v
       WHERE EXISTS (SELECT 1 FROM translation t WHERE t.sentence_id = v.sentence_id)
         AND NOT EXISTS (SELECT 1 FROM sentence_hidden h WHERE h.sentence_id = v.sentence_id)
       ORDER BY embedding <=> $1::halfvec LIMIT ${candidateSentences}`,
      [literal],
    );
    return [nearestSenses as Row[], nearestSentences.map((r) => Number(r.sentence_id))] as const;
  });
  const nearest = new Map<number, number>();
  for (const r of senses) {
    if (nearest.size === shown) break;
    const lexemeId = Number(r.lexeme_id);
    if (!nearest.has(lexemeId)) nearest.set(lexemeId, Number(r.sense_id));
  }
  const ids = [...nearest.keys()];
  const shownSentenceIds = distinctSentences(ctx, sentenceIds, relatedSentences);
  const [found, glosses, grammar, sentences] = await Promise.all([
    hits(ctx, ids),
    ctx.all(
      `SELECT sense_id, string_agg(text, '; ' ORDER BY position) AS sense FROM gloss WHERE sense_id = ANY($1::int[]) GROUP BY sense_id`,
      [...nearest.values()],
    ),
    relatedGrammar(ctx, literal),
    shownSentenceIds.then((ids) => linkedSentences(ctx, ids, () => false)),
  ]);
  const senseText = new Map(glosses.map((g) => [Number(g.sense_id), str(g.sense)]));
  const relatedHits = found.map((hit, i): RelatedHit => ({ ...hit, sense: senseText.get(nearest.get(ids[i]!)!) ?? "" }));
  const sourceIds = new Set([
    ...relatedHits.map((h) => h.sourceId),
    ...grammar.sourceIds,
    ...sentences.flatMap((s) => [s.sourceId, ...s.translations.map((t) => t.sourceId)]),
    ...(await modelSources(ctx, await shownSentenceIds)),
  ]);
  sourceIds.add(ctx.semanticIndex.sourceId);
  return { query, available: true, hits: relatedHits, grammar: grammar.points, sentences, sources: selectSources(ctx, [...sourceIds]) };
}

// The grammar points nearest the query, by the cosine of every point's vector: they're few enough to rank in full.
export async function relatedGrammar(ctx: QueryContext, literal: string): Promise<{ points: RelatedGrammarPoint[]; sourceIds: string[] }> {
  const [rows, summaries] = await Promise.all([
    ctx.all(
      `SELECT grammar_point_id, embedding <=> $1::halfvec AS distance FROM grammar_point_vector
       ORDER BY distance, grammar_point_id LIMIT ${relatedGrammarPoints}`,
      literal,
    ),
    grammarSummaries(ctx),
  ]);
  const found = rows.flatMap((r) => summaries.get(Number(r.grammar_point_id)) ?? []);
  return { points: found.map((p) => p.summary), sourceIds: found.flatMap((p) => p.sourceIds) };
}

// The first `limit` of the sentences given, in order, each text once and each first translation's `translationKey`
// once, leaving out those whose text is one of `skip`'s.
export async function distinctSentences(ctx: QueryContext, ids: number[], limit: number, skip: string[] = []): Promise<number[]> {
  const [rows, sentenceTranslations] = await Promise.all([
    ctx.all("SELECT id, text FROM sentence s WHERE id = ANY($1::int[]) AND NOT EXISTS (SELECT 1 FROM sentence_hidden h WHERE h.sentence_id = s.id)", ids),
    translations(ctx, ids),
  ]);
  const byId = new Map(rows.map((r) => [Number(r.id), str(r.text)]));
  const texts = new Set<string>(skip);
  const keys = new Set<string>();
  const kept: number[] = [];
  // One pass, so a sentence left out by its text doesn't hold its translation's key against a later one.
  for (const id of ids) {
    const text = byId.get(id);
    if (text === undefined) continue;
    const translation = sentenceTranslations.get(id)?.[0]?.text;
    const key = translation === undefined ? undefined : translationKey(translation);
    if (texts.has(text) || (key !== undefined && keys.has(key))) continue;
    texts.add(text);
    if (key !== undefined) keys.add(key);
    kept.push(id);
    if (kept.length === limit) break;
  }
  return kept;
}
