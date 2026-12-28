import type { QueryContext, Row } from "./context.ts";
import { grammarSummaries } from "./grammar.ts";
import type { Level } from "./levels.ts";
import { ratingLevel } from "./levels.ts";
import type { Feature, ListRequest } from "./node-list.ts";
import { listDetails, nodeList } from "./node-list.ts";
import { listRelation, partShare } from "./ranking.ts";
import { distinctSentences } from "./semantic-search.ts";
import { rated, str, wordFeature } from "./shared.ts";
import { clearsFloor, meaningCandidates, meaningScore, similarSentences } from "./similar.ts";
import type { EntryCharacter, NodeList, SentenceWord } from "./types.ts";
import { functionPos, partTies } from "./wall.ts";

/** The sentences like a sentence, most similar first, before their text is read (`#similar`). */
export interface SimilarSentences {
  hits: { id: number; score: number; rating?: number; level?: Level }[];
  marked: Set<string>;
  sourceIds: string[];
}

/** Nearby sentence vectors, with duplicate texts and translations collapsed. */
export async function similar(ctx: QueryContext, id: number, language: string, text: string): Promise<SimilarSentences> {
  const none: SimilarSentences = { hits: [], marked: new Set(), sourceIds: [] };
  if (!ctx.semanticIndex) return none;
  const [vector] = await ctx.all("SELECT embedding::text AS embedding FROM sentence_vector WHERE sentence_id = $1", id);
  if (!vector) return none;
  const rows = await ctx.sql.begin(async (tx) => {
    await tx.unsafe(`SET LOCAL hnsw.ef_search = ${3 * meaningCandidates}`);
    return await tx.unsafe(
      `SELECT v.sentence_id, 1 - v.distance AS score, r.rating, r.level FROM (
         SELECT v.sentence_id, embedding <=> $1::halfvec AS distance
         FROM sentence_vector v JOIN sentence s ON s.id = v.sentence_id
         WHERE s.language = $2 AND v.sentence_id <> $3
           AND NOT EXISTS (SELECT 1 FROM sentence_hidden h WHERE h.sentence_id = s.id)
         ORDER BY embedding <=> $1::halfvec LIMIT ${meaningCandidates}
       ) v LEFT JOIN sentence_rating r ON r.sentence_id = v.sentence_id
       ORDER BY v.distance, v.sentence_id`,
      [str(vector.embedding), language, id],
    );
  });
  const ranked = new Map(rows.filter((row) => clearsFloor(meaningScore(Number(row.score))))
    .map((row) => [Number(row.sentence_id), row]));
  const kept = await distinctSentences(ctx, [...ranked.keys()], similarSentences, [text]);
  return {
    hits: kept.map((id) => {
      const row = ranked.get(id)!;
      return {
        id, score: meaningScore(Number(row.score)),
        ...(row.rating == null ? {} : { rating: Math.round(Number(row.rating)), level: Number(row.level) as Level }),
      };
    }),
    marked: new Set(),
    sourceIds: kept.length ? [ctx.semanticIndex.sourceId] : [],
  };
}

/** The sentence's related examples and its component words, grammar points and characters. */
export async function sentenceRelatedList(ctx: QueryContext,
  id: number,
  parts: { words: SentenceWord[]; characters: EntryCharacter[]; links: Row[]; pointIds: number[]; similar: Promise<SimilarSentences> },
  request: ListRequest,
  sources: string[],
): Promise<NodeList> {
  const { words, characters, links } = parts;
  const lexemeOf = new Map(links.map((r) => [`${str(r.source_id)}/${str(r.source_ref)}`, Number(r.lexeme_id)]));
  const byLexeme = new Map<number, { word: SentenceWord; content: boolean }>();
  for (const word of words) {
    const lexeme = lexemeOf.get(`${word.sourceId}/${word.ref}`);
    if (lexeme === undefined) continue;
    const content = !word.pos.some((pos) => functionPos.has(pos));
    if (!byLexeme.has(lexeme) || content) byLexeme.set(lexeme, { word, content });
  }
  const listedWords = [...byLexeme].map(([lexeme, part]) => ({ lexeme, ...part }));
  const [similar, kinds, summaries] = await Promise.all([
    parts.similar,
    ctx.all("SELECT id, kind FROM lexeme WHERE id = ANY($1::int[])", listedWords.map((word) => word.lexeme)),
    grammarSummaries(ctx),
  ]);
  const kindOf = new Map(kinds.map((r) => [Number(r.id), str(r.kind)]));
  const wordTie = partTies(listedWords.filter((word) => word.content), (word) => word.word.rating);
  const headwords = new Set(words.map((w) => w.headword));
  const kanji = characters.filter((c) => !headwords.has(c.text));
  const characterTie = partTies(kanji, (c) => c.rating);
  const points = parts.pointIds.flatMap((point) => {
    const summary = summaries.get(point);
    return summary ? [{ point, ...summary }] : [];
  });
  const grammarTie = partTies(points, (p) => p.rating);
  const features: Feature[] = [
    ...listedWords.map((part, i): Feature => ({
      ...wordFeature({ lexeme_id: part.lexeme, kind: kindOf.get(part.lexeme), rating: part.word.rating }, "part", i),
      tie: part.content ? partShare * wordTie(part) : listRelation.functionWord,
      part: true,
    })),
    ...points.map(({ point, rating, summary }, i): Feature => ({
      kind: "grammar",
      key: `grammar/${summary.slug}`,
      id: point,
      relation: "part",
      ...rated(rating, ratingLevel),
      tie: partShare * grammarTie(points[i]!),
      readings: [],
      place: i,
      part: true,
    })),
    ...kanji.map((c, i): Feature => ({
      kind: "character",
      key: `character/${c.text}`,
      id: c.text,
      relation: "part",
      ...rated(c.rating, ratingLevel),
      tie: partShare * characterTie(c),
      readings: [],
      place: i,
      part: true,
    })),
    ...similar.hits.map(({ id: sentence, score, rating, level }, i): Feature => ({
      kind: "sentence",
      key: `sentence/${sentence}`,
      id: sentence,
      relation: "similar",
      ...(rating === undefined ? {} : { rating }),
      ...(level === undefined ? {} : { level }),
      tie: Math.min(1, Math.max(0, score)),
      readings: [],
      place: i,
    })),
  ];
  return nodeList(ctx, "sentence", features, [], request, undefined, async (placed) => {
    const payloads = await listDetails(ctx, placed, { sentence: id, marked: similar.marked }, sources);
    if (placed.some((f) => f.relation === "similar")) sources.push(...similar.sourceIds);
    return payloads;
  });
}
