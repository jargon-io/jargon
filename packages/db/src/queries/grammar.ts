import type { QueryContext, Row } from "./context.ts";
import { crowding, levelStarts } from "./distribution.ts";
import { explanationNodes, mentionedIn } from "./explanation-links.ts";
import { frequencyStats } from "./frequency-stats.ts";
import { grammarExamples, listedGrammarExamples } from "./grammar-examples.ts";
import { ratingLevel } from "./levels.ts";
import { wordFacts } from "./lexeme-search.ts";
import { memo, memoBy, readerMemo } from "./memo.ts";
import type { Feature, ListRequest } from "./node-list.ts";
import { listDetails, nodeList, sentenceFeatures } from "./node-list.ts";
import { listRelation } from "./ranking.ts";
import { mentionFeature, patternText, rated, str, withRating, wordFeature } from "./shared.ts";
import { selectSources } from "./source.ts";
import type { Distribution, GrammarExplanation, GrammarIndex, GrammarListItem, GrammarPoint, GrammarRating, GrammarSourcePoint, RelatedGrammarPoint, SearchHit } from "./types.ts";
import { hits } from "./word.ts";

// A model's or a rule's explanation of the point aliased `p`, the first: a source's text is a model's input, and no page shows it.
export const ownExplanation = (column: string) =>
  `(SELECT e.${column} FROM grammar_explanation e JOIN source o ON o.id = e.source_id WHERE e.grammar_point_id = p.id AND o.kind <> 'source' AND e.format = 'text' AND e.language = 'en' ORDER BY e.id LIMIT 1)`;
// A grammar point's line in a list, for the point aliased `p`: its one-sentence meaning (`grammar_point_summary`), else
// its first generated explanation, which the caller cuts to its first sentence.

// A grammar point's line in a list, for the point aliased `p`: its one-sentence meaning (`grammar_point_summary`), else
// its first generated explanation, which the caller cuts to its first sentence.
export const pointSummary = `coalesce(
  (SELECT s.summary FROM grammar_point_summary s WHERE s.grammar_point_id = p.id AND s.language = 'en' ORDER BY s.source_id LIMIT 1),
  ${ownExplanation("text")})`;
// The source of that line, which the footer credits: a model's, when a model wrote it.
export const pointSummarySource = `coalesce(
  (SELECT s.source_id FROM grammar_point_summary s WHERE s.grammar_point_id = p.id AND s.language = 'en' ORDER BY s.source_id LIMIT 1),
  ${ownExplanation("source_id")})`;

/** A grammar point as every list shows it, and what search matches it by. */
export interface GrammarSummary {
  summary: RelatedGrammarPoint;
  /** The sources a list that shows it credits: the point's, its source points' and its line's. */
  sourceIds: string[];
  /** Its pattern and its source points', without their ～ and split at their alternatives, as search compares them. */
  alternatives: string[];
  rating?: number;
}

/** The first sentence of a text's first line: up to a full stop, question or exclamation mark that ends a word. */
export function firstSentence(text: string): string {
  const line = text.split("\n")[0]!.trim();
  return /^.*?[.!?](?=\s|$)/.exec(line)?.[0] ?? line;
}

// A grammar point as a list shows it, with its rating, rounded where the list rounds every rating.
export function listedPoint(point: GrammarSummary, round = false): RelatedGrammarPoint & { rating?: number } {
  return { ...point.summary, ...(point.rating === undefined ? {} : { rating: round ? Math.round(point.rating) : point.rating }) };
}

// A sentence's grammar points from its match rows, each once with every token that spells it, in the order the
// sentence first uses them. `row` is the point's first row, and `id` names the column that holds the point's ID.
export function pointUses(rows: Row[], id: string): { row: Row; positions: number[] }[] {
  const points = new Map<number, { row: Row; positions: Set<number> }>();
  for (const m of rows) {
    const pointId = Number(m[id]);
    const entry = points.get(pointId) ?? { row: m, positions: new Set<number>() };
    for (let p = Number(m.position); p < Number(m.position) + Number(m.length); p++) entry.positions.add(p);
    points.set(pointId, entry);
  }
  return [...points.values()]
    .map(({ row, positions }) => ({ row, positions: [...positions].toSorted((a, b) => a - b) }))
    .sort((a, b) => a.positions[0]! - b.positions[0]!);
}

// Every grammar point as a list shows it, with its pattern's alternatives as search matches them, its source points'
// patterns among them, its rating, and the sources a list that shows it credits: its own and its source points'. Read once.
export const grammarSummaries = readerMemo((ctx: QueryContext) => memo(() =>
  ctx.all(
    `SELECT p.id, p.slug, p.source_id, p.language, p.pattern, r.rating,
       (SELECT array_agg(DISTINCT s.pattern) FROM grammar_point_source s WHERE s.grammar_point_id = p.id) AS patterns,
       (SELECT array_agg(DISTINCT s.source_id) FROM grammar_point_source s WHERE s.grammar_point_id = p.id) AS member_sources,
       ${pointSummary} AS explanation, ${pointSummarySource} AS summary_source
     FROM grammar_point p LEFT JOIN grammar_point_rating r ON r.grammar_point_id = p.id ORDER BY p.id`,
  ).then(
    (rows) =>
      new Map(
        rows.map((point) => {
          const summary = point.explanation == null ? undefined : firstSentence(str(point.explanation));
          const pattern = str(point.pattern);
          const patterns = [pattern, ...((point.patterns as string[] | null) ?? [])];
          return [
            Number(point.id),
            {
              summary: {
                slug: str(point.slug),
                language: str(point.language),
                pattern,
                ...(summary ? { summary } : {}),
              },
              sourceIds: [str(point.source_id), ...((point.member_sources as string[] | null) ?? []), ...(summary && point.summary_source != null ? [str(point.summary_source)] : [])],
              alternatives: [...new Set(patterns.flatMap((p) => p.split(/[/／・、,]|\s+or\s+/)).map(patternText).filter(Boolean))],
              ...(point.rating == null ? {} : { rating: Number(point.rating) }),
            } satisfies GrammarSummary,
          ];
        }),
      ),
  ),
));

// The grammar points built on a word (`grammar_point_word`) or whose pattern is written with a character
// (`grammar_point_character`), the point with the most matched sentences first, and the sources of the links and of
// the points: theirs, their source points' and their lines'.
export async function linkedGrammar(ctx: QueryContext, link: { lexeme: number } | { codepoint: number }): Promise<{ points: (RelatedGrammarPoint & { rating?: number })[]; ids: number[]; sources: string[] }> {
  const [table, column, key] = "lexeme" in link ? ["grammar_point_word", "lexeme_id", link.lexeme] : ["grammar_point_character", "codepoint", link.codepoint];
  const [rows, summaries] = await Promise.all([
    ctx.all(
      `SELECT c.grammar_point_id, c.source_id FROM ${table} c JOIN grammar_point p ON p.id = c.grammar_point_id
       LEFT JOIN grammar_point_match_summary m ON m.grammar_point_id = p.id
       WHERE c.${column} = $1 ORDER BY coalesce(m.sentences, 0) DESC, p.position, p.id`,
      key,
    ),
    grammarSummaries(ctx),
  ]);
  const found = rows.flatMap((r) => summaries.get(Number(r.grammar_point_id)) ?? []);
  return {
    points: found.map((p) => listedPoint(p)),
    ids: rows.flatMap((r) => (summaries.has(Number(r.grammar_point_id)) ? [Number(r.grammar_point_id)] : [])),
    sources: [...new Set([...rows.map((r) => str(r.source_id)), ...found.flatMap((p) => p.sourceIds)])],
  };
}

// The words a grammar point is built on (`grammar_point_word`), in its list's order, and the source of each link.
export async function pointWords(ctx: QueryContext, pointId: number): Promise<{ words: (SearchHit & { rating?: number })[]; ids: number[]; kinds: string[]; links: string[] }> {
  // The link's source and the word's, whose gloss the row shows.
  const rows = await ctx.all(
    `SELECT w.lexeme_id, w.source_id, l.source_id AS lexeme_source, l.kind FROM grammar_point_word w JOIN lexeme l ON l.id = w.lexeme_id
     WHERE w.grammar_point_id = $1 ORDER BY w.position`,
    pointId,
  );
  const ids = rows.map((r) => Number(r.lexeme_id));
  const [wordHits, facts] = await Promise.all([hits(ctx, ids), wordFacts(ctx, ids)]);
  const words = wordHits.map((hit, i) => {
    const rating = facts.get(ids[i]!)?.rating;
    return { ...hit, ...(rating === undefined ? {} : { rating }) };
  });
  return { words, ids, kinds: rows.map((r) => str(r.kind)), links: rows.map((r) => str(r.source_id)) };
}

// The characters a grammar point's pattern is written with (`grammar_point_character`), in its list's order, each
// rated by its rank among Japanese kanji, as its own page is, with the source of its link.
export async function pointCharacters(ctx: QueryContext, pointId: number): Promise<{ text: string; rating?: number; source: string }[]> {
  const [rows, stats] = await Promise.all([
    ctx.all(
      "SELECT c.text, g.source_id FROM grammar_point_character g JOIN character c ON c.codepoint = g.codepoint WHERE g.grammar_point_id = $1 ORDER BY g.position",
      pointId,
    ),
    frequencyStats(ctx, "ja"),
  ]);
  return rows.map((r) => ({ ...withRating({ text: str(r.text) }, stats), source: str(r.source_id) }));
}

/**
 * Every grammar point of `language`, easiest first by rating, a point with no rating last, then in its file's order.
 * A point rates at the easiest level of its source points; the levels themselves aren't listed.
 */
export async function readGrammar(ctx: QueryContext, language: string): Promise<GrammarIndex> {
  const [rows, summaries] = await Promise.all([
    ctx.all(
      `SELECT p.id, examples.sentences
       FROM grammar_point p LEFT JOIN grammar_point_rating r ON r.grammar_point_id = p.id
       LEFT JOIN (
         SELECT grammar_point_id, count(DISTINCT text) AS sentences FROM (${grammarExamples}) e GROUP BY grammar_point_id
       ) examples ON examples.grammar_point_id = p.id
       WHERE p.language = $1
       ORDER BY r.rating NULLS LAST, p.position, p.id`,
      language,
    ),
    grammarSummaries(ctx),
  ]);
  const listed = rows.flatMap((r) => {
    const point = summaries.get(Number(r.id));
    return point ? [{ point, sentences: Number(r.sentences ?? 0) }] : [];
  });
  const points = listed.map(
    ({ point, sentences }): GrammarListItem => ({
      slug: point.summary.slug,
      pattern: point.summary.pattern,
      ...(point.summary.summary ? { summary: point.summary.summary } : {}),
      ...(point.rating === undefined ? {} : { rating: point.rating }),
      sentences,
    }),
  );
  return { language, points, sources: selectSources(ctx, [...new Set(listed.flatMap(({ point }) => point.sourceIds))]) };
}

/**
 * One grammar point by its slug, or undefined, with the source points it's made of, with their levels, which the footer
 * credits, and its list (`#nodeList`): its explanations, the words it's built on and those whose forms spell it, its
 * pattern's characters, points whose explanations link it and its sentences, one page as `request` filters them.
 */
export async function readGrammarPoint(ctx: QueryContext, slug: string, request: ListRequest = {}): Promise<GrammarPoint | undefined> {
  const [point] = await ctx.all(
    `SELECT p.id, p.source_id, p.slug, p.language, p.pattern, r.rating FROM grammar_point p
     LEFT JOIN grammar_point_rating r ON r.grammar_point_id = p.id WHERE p.slug = $1`,
    slug.replaceAll("\0", ""),
  );
  if (!point) return undefined;
  const id = Number(point.id);
  const memberRows = await ctx.all(
    "SELECT source_id, source_ref, pattern FROM grammar_point_source WHERE grammar_point_id = $1 ORDER BY source_id, position, source_ref",
    id,
  );
  // An explanation names a grammar point by a source point of it: each member's address names this point.
  const addresses = memberRows.map((m) => `grammar:${str(m.source_id)}/${str(m.source_ref)}`);
  const [levelRows, explanationRows, summaryRows, words, characters, mentions] = await Promise.all([
    ctx.all("SELECT source_id, source_ref, scheme, level, rank FROM grammar_point_level WHERE grammar_point_id = $1 ORDER BY scheme, rank", id),
    // The page shows the explanations a model or a rule wrote: a source's text is the model's input, not the page's.
    ctx.all(
      `SELECT e.source_id, e.source_ref, e.heading, e.language, e.text, e.format FROM grammar_explanation e JOIN source s ON s.id = e.source_id
       WHERE e.grammar_point_id = $1 AND s.kind <> 'source' ORDER BY e.id`,
      id,
    ),
    ctx.all("SELECT source_id, title, summary FROM grammar_point_summary WHERE grammar_point_id = $1 AND language = 'en' ORDER BY source_id LIMIT 1", id),
    pointWords(ctx, id),
    pointCharacters(ctx, id),
    Promise.all(addresses.map((a) => mentionedIn(ctx, a, id))),
  ]);
  // A point that links two of its source points is listed once, with the sources of both links.
  const mentioned = new Map<number, { id: number; rating?: number; sources: string[] }>();
  for (const m of mentions.flat()) {
    const seen = mentioned.get(m.id);
    if (seen) seen.sources.push(...m.sources);
    else mentioned.set(m.id, { ...m, sources: [...m.sources] });
  }
  const members = memberRows.map(
    (m): GrammarSourcePoint => ({
      sourceId: str(m.source_id),
      ref: str(m.source_ref),
      pattern: str(m.pattern),
      levels: levelRows
        .filter((l) => l.source_id === m.source_id && l.source_ref === m.source_ref)
        .map((l) => ({ scheme: str(l.scheme), level: str(l.level), rank: Number(l.rank), sourceId: str(l.source_id) })),
    }),
  );
  const [summary] = summaryRows;
  const citedSources = new Map<GrammarExplanation, string[]>();
  const explanations = explanationRows.map(
    (e): GrammarExplanation => ({
      sourceId: str(e.source_id),
      ref: str(e.source_ref),
      heading: str(e.heading),
      language: str(e.language),
      text: str(e.text),
      ...(str(e.format) === "jargon" ? { format: "jargon" as const } : {}),
    }),
  );
  // The nodes the markup explanations name, resolved as the page draws them, and their sources for the footer.
  const marked = explanations.filter((e) => e.format === "jargon");
  await Promise.all(marked.map(async (explanation) => {
    const resolved = await explanationNodes(ctx, [explanation.text]);
    explanation.nodes = resolved.nodes;
    citedSources.set(explanation, resolved.sources);
  }));
  const pointSource = str(point.source_id);
  const [source] = selectSources(ctx, [pointSource]);
  if (!source) throw new Error(`grammar point ${id} names a missing source`);
  // The footer credits the point's own data, its source points and its summary, on every page, and the rest by what
  // the list's page shows: a page narrowed to words credits no explanation's model and no sentence's matcher.
  const others = [...members.map((m) => m.sourceId), ...(summary ? [str(summary.source_id)] : [])];
  const features: Feature[] = [
    ...explanations.map((e, i): Feature => ({ kind: "explanation", key: `explanation/${e.sourceId}/${e.ref}`, id: i, relation: "explanation", tie: 1, readings: [], place: i, span: true })),
    ...words.ids.map((lexemeId, i) => wordFeature({ lexeme_id: lexemeId, kind: words.kinds[i], rating: words.words[i]!.rating }, "grammarWord", i)),
    ...characters.map((c, i): Feature => ({ kind: "character", key: `character/${c.text}`, id: c.text, relation: "patternCharacter", ...rated(c.rating, ratingLevel), tie: listRelation.patternCharacter, readings: [], place: i })),
    ...[...mentioned.values()].map((m, i) => mentionFeature(m, i)),
  ];
  const sentences = await sentenceFeatures(ctx, { point: id }, []);
  const list = await nodeList(ctx, "grammar", features, [], request, sentences, async (placed) => {
    const payloads = await listDetails(ctx, placed, { point: id }, others);
    for (const f of placed) {
      if (f.kind === "explanation") {
        const e = explanations[Number(f.id)]!;
        payloads.set(f.key, { kind: "explanation", explanation: { sourceId: e.sourceId, ref: e.ref, heading: e.heading } });
        others.push(e.sourceId, ...(citedSources.get(e) ?? []));
      } else if (f.relation === "grammarWord") others.push(...words.ids.flatMap((w, i) => (w === f.id ? [words.links[i]!] : [])));
      else if (f.relation === "patternCharacter") others.push(...characters.flatMap((c) => (c.text === f.id ? [c.source] : [])));
      else if (f.relation === "mentionedIn") others.push(...(mentioned.get(Number(f.id))?.sources ?? []));
    }
    const sentenceIds = placed.flatMap((feature) => feature.kind === "sentence" ? [Number(feature.id)] : []);
    if (sentenceIds.length) {
      const linked = await ctx.all(
        `SELECT source_ids FROM (${listedGrammarExamples}) e WHERE e.grammar_point_id = $1 AND e.sentence_id = ANY($2::int[])`,
        id,
        sentenceIds,
      );
      others.push(...linked.flatMap((row) => row.source_ids as string[]));
    }
    return payloads;
  });
  return {
    slug: str(point.slug),
    language: str(point.language),
    pattern: str(point.pattern),
    ...(summary ? { title: str(summary.title), summary: str(summary.summary) } : {}),
    ...(point.rating == null ? {} : { rating: Number(point.rating), difficulty: await grammarRating(ctx, str(point.language), Number(point.rating)) }),
    members,
    explanations,
    words: words.words,
    list,
    sources: [source, ...selectSources(ctx, [...new Set(others)].filter((s) => s !== pointSource))],
  };
}

// A language's rated grammar points, counted at each whole rating, and their curve, as `#ratedSentences` counts
// sentences: a point's level is cut as a word's is (`ratingLevel`), on the difficulty scale.
export const ratedGrammar = readerMemo((ctx: QueryContext) => memoBy(async (language: string): Promise<{ counts: (readonly [number, number])[]; total: number; distribution: Distribution }> => {
  const rows = await ctx.all(
    `SELECT floor(r.rating::double precision + 0.5) AS rating, count(*) AS n FROM grammar_point_rating r JOIN grammar_point p ON p.id = r.grammar_point_id
     WHERE p.language = $1 GROUP BY 1 ORDER BY 1`,
    language,
  );
  const counts = rows.map((row) => [Number(row.rating), Number(row.n)] as const);
  const atLevel = (level: number) => counts.reduce((sum, [rating, n]) => sum + (ratingLevel(rating) === level ? n : 0), 0);
  return { counts, total: counts.reduce((sum, [, n]) => sum + n, 0), distribution: { density: crowding(counts), levels: levelStarts(atLevel) } };
}));

// A grammar point's level and its place among its language's rated points: points of one rating share a place.
export async function grammarRating(ctx: QueryContext, language: string, rating: number): Promise<GrammarRating> {
  const { counts, total, distribution } = await ratedGrammar(ctx, language);
  const value = Math.round(rating);
  const rank = counts.reduce((sum, [r, n]) => sum + (r < value ? n : 0), 0) + 1;
  const tied = counts.find(([r]) => r === value)?.[1] ?? 1;
  return { value, level: ratingLevel(value), rank, tied, total, harderThan: total > 0 ? (rank - 1) / total : 0, ...(total > 0 ? { distribution } : {}) };
}
