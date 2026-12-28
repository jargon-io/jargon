import type { QueryContext, Row } from "./context.ts";
import { grammarSummaries } from "./grammar.ts";
import type { Level } from "./levels.ts";
import { ratingLevel } from "./levels.ts";
import { memo, memoBy, readerMemo } from "./memo.ts";
import type { Feature, ListRequest } from "./node-list.ts";
import { listDetails, nodeList } from "./node-list.ts";
import { listRelation, partShare } from "./ranking.ts";
import { distinctSentences } from "./semantic-search.ts";
import { groupBy, rated, str, wordFeature } from "./shared.ts";
import { candidatePoints, candidatesPerPoint, grammarCandidates, meaningCandidates, pointWeight, similarScore, similarSentences } from "./similar.ts";
import type { EntryCharacter, NodeList, SentenceWord } from "./types.ts";
import { functionPos, partTies } from "./wall.ts";

/** The sentences like a sentence, most similar first, before their text is read (`#similar`). */
export interface SimilarSentences {
  hits: { id: number; score: number; rating?: number; level?: Level }[];
  sourceIds: string[];
}

// Count matched sentences, including distinct sentences with the same text.
const pointSentenceCounts = readerMemo((ctx: QueryContext) => memo(async () => {
  const rows = await ctx.all("SELECT grammar_point_id, count(DISTINCT sentence_id) AS sentences FROM grammar_point_match GROUP BY grammar_point_id");
  return new Map(rows.map((r) => [Number(r.grammar_point_id), Number(r.sentences)]));
}));

const languageSentenceCount = readerMemo((ctx: QueryContext) => memoBy(async (language: string) => {
  const [row] = await ctx.all("SELECT count(*) AS sentences FROM sentence WHERE language = $1", language);
  return Number(row?.sentences ?? 0);
}));

/** Candidates from the rarest grammar points and the nearest vectors. */
export async function similar(
  ctx: QueryContext, id: number, language: string, text: string, ownMatches: Promise<Row[]>,
): Promise<SimilarSentences> {
  const [matches, [vector]] = await Promise.all([
    ownMatches,
    ctx.semanticIndex ? ctx.all("SELECT embedding::text AS embedding FROM sentence_vector WHERE sentence_id = $1", id) : [],
  ]);
  const target = new Set(matches.map((m) => Number(m.grammar_point_id)));
  const [counts, total] = target.size
    ? await Promise.all([pointSentenceCounts(ctx), languageSentenceCount(ctx, language)])
    : [new Map<number, number>(), 0] as const;
  const weight = (point: number) => pointWeight(counts.get(point) ?? 0, total);
  const rarest = [...target].sort((a, b) => weight(b) - weight(a) || a - b).slice(0, candidatePoints);
  const embedding = vector && str(vector.embedding);
  const [byGrammar, byMeaning] = await Promise.all([
    rarest.length
      ? ctx.all(
          `SELECT g.sentence_id FROM unnest($1::int[], $2::float8[]) AS w(point, weight)
           CROSS JOIN LATERAL (
             SELECT sentence_id FROM grammar_point_match_sentence WHERE grammar_point_id = w.point
             ORDER BY position LIMIT ${candidatesPerPoint}
           ) g JOIN sentence s ON s.id = g.sentence_id
           WHERE g.sentence_id <> $3 AND s.language = $4
           GROUP BY g.sentence_id ORDER BY sum(w.weight) DESC, g.sentence_id LIMIT ${grammarCandidates}`,
          rarest, rarest.map(weight), id, language,
        )
      : [],
    embedding === undefined
      ? []
      : ctx.sql.begin(async (tx) => {
          await tx.unsafe(`SET LOCAL hnsw.ef_search = ${3 * meaningCandidates}`);
          return await tx.unsafe(
            `SELECT v.sentence_id FROM sentence_vector v JOIN sentence s ON s.id = v.sentence_id
             WHERE s.language = $2 AND v.sentence_id <> $3
               AND NOT EXISTS (SELECT 1 FROM sentence_hidden h WHERE h.sentence_id = s.id)
             ORDER BY v.embedding <=> $1::halfvec LIMIT ${meaningCandidates}`,
            [embedding, language, id],
          );
        }),
  ]);
  const candidates = [...new Set([...byGrammar, ...byMeaning].map((r) => Number(r.sentence_id)))];
  if (candidates.length === 0) return { hits: [], sourceIds: [] };
  const [candidateMatches, cosineRows] = await Promise.all([
    target.size
      ? ctx.all("SELECT DISTINCT sentence_id, grammar_point_id FROM grammar_point_match WHERE sentence_id = ANY($1::int[])", candidates)
      : [],
    embedding === undefined
      ? []
      : ctx.all("SELECT sentence_id, 1 - (embedding <=> $1::halfvec) AS cosine FROM sentence_vector WHERE sentence_id = ANY($2::int[])", embedding, candidates),
  ]);
  const points = groupBy(candidateMatches, "sentence_id");
  const cosines = new Map(cosineRows.map((r) => [Number(r.sentence_id), Number(r.cosine)]));
  const scores = new Map<number, number>();
  for (const candidate of candidates) {
    const grammar = new Set(points.get(candidate)?.map((r) => Number(r.grammar_point_id)));
    const score = similarScore(target, grammar, weight, embedding === undefined ? undefined : cosines.get(candidate) ?? 0);
    if (score !== undefined) scores.set(candidate, score);
  }
  if (scores.size === 0) return { hits: [], sourceIds: [] };
  const ranked = [...scores.keys()].sort((a, b) => scores.get(b)! - scores.get(a)! || a - b);
  const kept = await distinctSentences(ctx, ranked, similarSentences, [text]);
  const ratings = await ctx.all("SELECT sentence_id, rating, level FROM sentence_rating WHERE sentence_id = ANY($1::int[])", kept);
  const ratedById = new Map(ratings.map((r) => [Number(r.sentence_id), r]));
  return {
    hits: kept.map((id) => {
      const rating = ratedById.get(id);
      return {
        id, score: scores.get(id)!,
        ...(rating ? { rating: Math.round(Number(rating.rating)), level: Number(rating.level) as Level } : {}),
      };
    }),
    sourceIds: ctx.semanticIndex && kept.some((id) => cosines.has(id)) ? [ctx.semanticIndex.sourceId] : [],
  };
}

/** The sentence's related examples and its component words, grammar points and characters. */
export async function sentenceRelatedList(ctx: QueryContext,
  parts: { words: SentenceWord[]; characters: EntryCharacter[]; links: Row[]; matches: Row[]; similar: Promise<SimilarSentences> },
  request: ListRequest,
  sources: string[],
): Promise<NodeList> {
  const { words, characters, links, matches } = parts;
  const lexemeOf = new Map(links.map((r) => [`${str(r.source_id)}/${str(r.source_ref)}`, Number(r.lexeme_id)]));
  const uses = new Map<number, SentenceWord[]>();
  for (const word of words) {
    const lexeme = lexemeOf.get(`${word.sourceId}/${word.ref}`);
    if (lexeme === undefined) continue;
    const seen = uses.get(lexeme) ?? [];
    seen.push(word);
    uses.set(lexeme, seen);
  }
  const summaries = await grammarSummaries(ctx);
  const spans = matches.flatMap((m) => {
    const pattern = summaries.get(Number(m.grammar_point_id))?.summary.pattern.replaceAll("～", "");
    return pattern === undefined ? [] : [{ pattern, start: Number(m.position), end: Number(m.position) + Number(m.length) }];
  });
  // Keep a word if any of its uses isn't already represented by a grammar point spelled the same way.
  const covered = (word: SentenceWord) => word.runs.every((run) =>
    spans.some(({ pattern, start, end }) => pattern === word.headword && start <= run.position && run.position + run.length <= end),
  );
  const listedWords = [...uses].filter(([, words]) => !words.every(covered)).map(([lexeme, words]) => ({
    lexeme, word: words[0]!, content: words.some((word) => !word.pos.some((pos) => functionPos.has(pos))),
  }));
  const [similar, kinds] = await Promise.all([
    parts.similar,
    ctx.all("SELECT id, kind FROM lexeme WHERE id = ANY($1::int[])", listedWords.map((word) => word.lexeme)),
  ]);
  const kindOf = new Map(kinds.map((r) => [Number(r.id), str(r.kind)]));
  const wordTie = partTies(listedWords.filter((word) => word.content), (word) => word.word.rating);
  const headwords = new Set(words.map((w) => w.headword));
  const kanji = characters.filter((c) => !headwords.has(c.text));
  const characterTie = partTies(kanji, (c) => c.rating);
  const points = [...new Set(matches.map((m) => Number(m.grammar_point_id)))].flatMap((point) => {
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
    const payloads = await listDetails(ctx, placed, { points: new Set(points.map(({ point }) => point)) }, sources);
    if (placed.some((f) => f.relation === "similar")) sources.push(...similar.sourceIds);
    return payloads;
  });
}
