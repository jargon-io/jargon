import { characterHits, characterWordDetails } from "./character.ts";
import type { QueryContext, Row } from "./context.ts";
import { grammarSummaries } from "./grammar.ts";
import type { Level } from "./levels.ts";
import { selectedLevels } from "./levels.ts";
import { memoBy, readerMemo } from "./memo.ts";
import { listPageSize, meaningScale, placedSentences, placementDepth, placementWindow } from "./ranking.ts";
import { readTokens } from "./read-token.ts";
import { wordsByReading } from "./readings.ts";
import { lastPage } from "./result-types.ts";
import { addFacets, SentenceList, SentenceListBuilder } from "./sentence-list.ts";
import { linkedSentences, modelSources } from "./sentence.ts";
import { pageRequest, str } from "./shared.ts";
import type { EntrySentence, NodeList, NodeListFilter, NodeListItem, NodeListRelation, Page, SearchHit } from "./types.ts";
import { labelSources, sentenceSources } from "./usage.ts";
import type { Nearness, Ranked } from "./wall.ts";
import { byScore, facetCounts, filterWall, jaccard, kanaReadings, kindOrder, matches, rankWall, scored, tokenTie } from "./wall.ts";
import { hits } from "./word.ts";

/**
 * Sentences the lists kept for the nodes asked last hold together (`#sentenceFeatures`): 54 MB of them, at 18 bytes
 * each. The ten words with the most sentences have 1.6 million.
 */
export const keptSentences = 3_000_000;

/**
 * Sentences of a node's list read at a time (`#readSentenceFeatures`): finding the readings that many of a kanji
 * word's sentences show takes up to 50 ms, and no other request is answered meanwhile.
 */
export const listBatch = 200;

/** What a list of sentences is of: a word, a character, or a grammar point. */
export type SentenceOwner = { lexeme: number } | { character: number; text: string } | { point: number };

/** Whose list a page's items are read for: an owner of sentences, or a sentence, whose sentences like it mark the tokens of the points they share (`marked`). */
export type ListOwner = SentenceOwner | { sentence: number; marked: Set<string> };

/** What a node's list is asked for: its filter, as its URL gives it, and its page. */
export interface ListRequest extends NodeListFilter {
  page?: number;
  size?: number;
}

/** An item of a node's list before placement: what it's ranked and filtered by, how it ties to the node, and its ID. */
export type Feature = Ranked & { relation: NodeListRelation; id: number | string };

/** What an item of a node's list shows, read once it's placed on the page asked. */
export type ItemPayload = DistributiveOmit<NodeListItem, "rating" | "level" | "score" | "relation" | "readings">;

export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/**
 * The filter a request asks for, made whole: a kind the list has a name for, levels from 1 to 5, a reading of the
 * node's, and an order other than rank only with a kind. Anything else is left out.
 */
export function listFilter(request: NodeListFilter, readings: string[]): NodeListFilter {
  const kind = kindOrder.find((k) => k === request.kind);
  const level = selectedLevels(request.level);
  const reading = readings.find((r) => r === request.reading);
  const order = kind ? (["ranked", "easy", "source"] as const).find((o) => o === request.order && o !== "ranked") : undefined;
  return { ...(kind ? { kind } : {}), ...(level.length > 0 ? { level } : {}), ...(reading ? { reading } : {}), ...(order ? { order } : {}) };
}

// Where an owner's sentences are listed, and counted, by which column, and its key there.
export function sentenceList(of: SentenceOwner): [list: string, column: string, key: number] {
  if ("lexeme" in of) return ["lexeme_sentence", "lexeme_id", of.lexeme];
  if ("character" in of) return ["character_sentence", "codepoint", of.character];
  return ["grammar_point_match_sentence", "grammar_point_id", of.point];
}

function clampedPage(request: ReturnType<typeof pageRequest>, total: number): Page {
  const page = { page: request.page, size: request.size, total };
  return { ...page, page: Math.min(page.page, lastPage(page)) };
}

/**
 * A node's list from every item's features: the facets counted over them all, the items the filter
 * keeps placed to the end of the page asked (`rankWall`), and that page's items read in full by `details`. A word's,
 * a character's or a grammar point's sentences come apart from its other items, as `sentences`, which holds no object
 * for one: a word with tens of thousands places its best `placedSentences`, and only those are made items. The
 * rest follow them by score, past any page that can be asked. A sentence's own list has its sentences among
 * `features`. The reads are the features' queries, the nearness of the sentences placement may weigh, and the page's
 * details: as many whatever the item count.
 */
export async function nodeList(ctx: QueryContext,
  page: "entry" | "character" | "grammar" | "sentence",
  features: Feature[],
  readings: string[],
  request: ListRequest,
  sentences: SentenceList | undefined,
  details: (placed: Feature[]) => Promise<Map<string, ItemPayload>>,
): Promise<NodeList> {
  // A reading no item names narrows to nothing: it's neither offered nor kept.
  const filter = listFilter(request, readings.filter((r) => features.some((f) => f.readings.includes(r)) || sentences?.names(r)));
  const kept = features.filter((f) => matches(f, filter));
  const shown = clampedPage(pageRequest(request.page ?? 1, request.size ?? listPageSize, listPageSize), kept.length + (sentences?.kept(filter) ?? 0));
  const end = shown.page * shown.size;
  let placed: (Feature & { score: number })[];
  if (filter.order === "easy" || filter.order === "source") {
    // An order other than rank lists one kind: the node's sentences alone, or none of them.
    placed =
      sentences && filter.kind === "sentence"
        ? sentences.ordered(filter, filter.order, end - shown.size, end).map((f) => scored(f, page))
        : filterWall(kept, filter, page).slice(end - shown.size, end);
  } else {
    const pool = Math.max(placedSentences, end + placementWindow);
    const own = sentences ? [] : kept.flatMap((f) => (f.kind === "sentence" ? [scored(f, page)] : [])).sort(byScore);
    const best = sentences ? sentences.best(filter, pool) : own.slice(0, pool);
    const placeable = new Set(best.map((f) => f.key));
    // Placement weighs a sentence only once it's among the best of its kind not yet placed: no deeper than the page's end and a window.
    const near = await nearness(ctx, best.slice(0, Math.min(end, placementDepth) + placementWindow).map((f) => Number(f.id)));
    const ranked = rankWall([...kept.filter((f) => f.kind !== "sentence" || placeable.has(f.key)), ...(sentences ? best : [])], page, end, near);
    placed = [...ranked, ...own.slice(pool)].slice(end - shown.size, end);
  }
  const payloads = await details(placed);
  const items = placed.flatMap((f): NodeListItem[] => {
    const payload = payloads.get(f.key);
    if (!payload) return [];
    return [
      {
        ...payload,
        ...(f.rating === undefined ? {} : { rating: f.rating }),
        ...(f.level === undefined ? {} : { level: f.level }),
        score: f.score,
        relation: f.relation,
        ...(f.readings.length > 0 ? { readings: f.readings } : {}),
      } as NodeListItem,
    ];
  });
  const facets = facetCounts(features, filter, readings);
  return { items, page: shown, filter, facets: sentences ? addFacets(facets, sentences.tally(filter), readings) : facets };
}

/**
 * How near two of these sentences are, 0 to 1, the greater of the share of their words (`jaccard`) and their cosine
 * similarity in the semantic index, scaled as search scales a sentence's (`meaningScale`): two sentences of one language
 * sit at 0.7 and up, so 0.7 is far and 1 the same. A sentence not given is near none.
 */
export async function nearness(ctx: QueryContext, ids: number[]): Promise<Nearness<Feature>> {
  if (ids.length === 0) return () => 0;
  const [tokenRows, vectorRows] = await Promise.all([
    ctx.all(
      `SELECT sentence_id, array_agg(surface) FILTER (WHERE pos IS NULL OR pos NOT LIKE '補助記号%') AS words FROM sentence_token
       WHERE sentence_id = ANY($1::int[]) GROUP BY sentence_id`,
      ids,
    ),
    ctx.semanticIndex ? ctx.all("SELECT sentence_id, embedding::text AS embedding FROM sentence_vector WHERE sentence_id = ANY($1::int[])", ids) : [],
  ]);
  const words = new Map(tokenRows.map((r) => [Number(r.sentence_id), new Set(((r.words as string[] | null) ?? []).map(str))]));
  const vectors = new Map(
    vectorRows.map((r) => {
      const v = JSON.parse(str(r.embedding)) as number[];
      const norm = Math.hypot(...v) || 1;
      return [Number(r.sentence_id), v.map((x) => x / norm)];
    }),
  );
  const { floor, ceiling } = meaningScale.sentence;
  return (a, b) => {
    const [x, y] = [Number(a.id), Number(b.id)];
    const shared = jaccard(words.get(x) ?? new Set(), words.get(y) ?? new Set());
    const [u, v] = [vectors.get(x), vectors.get(y)];
    if (!u || !v) return shared;
    const cosine = u.reduce((sum, ui, i) => sum + ui * v[i]!, 0);
    return Math.max(shared, Math.min(1, Math.max(0, (cosine - floor) / (ceiling - floor))));
  };
}

/**
 * Every sentence of a word, a character or a grammar point as its list reads them (`SentenceList`): its rating, its
 * place easiest first, its tie by its tokens (`tokenTie`), and the node's readings named by its tokens. The dataset
 * lists each text once with its rating, word count and character readings. Word readings are read from linked tokens. They're read `listBatch` at a time, so a read holds a
 * batch's rows and no more, and kept for the nodes asked most recently, `keptSentences` sentences together:
 * は's 238,000 take 2 s to read, and 人's 40,000 took most of its page's time.
 */
export function sentenceFeatures(ctx: QueryContext, of: SentenceOwner, readings: string[]): Promise<SentenceList> {
  return keptSentenceFeatures(ctx, JSON.stringify([of, readings]));
}

export const keptSentenceFeatures = readerMemo((ctx: QueryContext) => memoBy(
  (key: string) => readSentenceFeatures(ctx, ...(JSON.parse(key) as [SentenceOwner, string[]])),
  // A list weighs its sentences, and as much again as a short list's own objects.
  { max: keptSentences, weigh: (list) => list.count + 256 },
));

export async function readSentenceFeatures(ctx: QueryContext, of: SentenceOwner, readings: string[]): Promise<SentenceList> {
  const [list, column, key] = sentenceList(of);
  // A word's tokens determine its reading facet. A character's tokens come from the dataset's list.
  const nodeTokens = "lexeme" in of
    ? `(SELECT json_agg(json_build_array(t.position, t.surface, t.reading, t.lexeme_id))
        FROM sentence_token t WHERE t.sentence_id = s.sentence_id AND t.lexeme_id = $1 AND t.reading IS NOT NULL)`
    : "NULL::json";
  const kana = "character" in of ? "s.kana" : "NULL::text";
  // A character's tokens come as one text, a line each, and many sentences share them: each is read once.
  const tokenReading = new Map<string, string | undefined>();
  const readingsOf = new Map<string, string[]>();
  const characterReadings = (text: string, kana: string): string[] => {
    let named = readingsOf.get(kana);
    if (named) return named;
    const found = new Set<string>();
    for (const token of kana.split("\n")) {
      if (!tokenReading.has(token)) {
        const tab = token.indexOf("\t");
        const word = { headword: tab < 0 ? token : token.slice(0, tab), ...(tab < 0 || tab === token.length - 1 ? {} : { reading: token.slice(tab + 1) }) };
        tokenReading.set(token, wordsByReading(text, readings, [word]).find((g) => g.words.length > 0)?.reading);
      }
      const reading = tokenReading.get(token);
      if (reading !== undefined) found.add(reading);
    }
    named = readings.filter((r) => found.has(r));
    readingsOf.set(kana, named);
    return named;
  };
  const builder = new SentenceListBuilder(readings, "lexeme" in of ? "entry" : "character" in of ? "character" : "grammar");
  // Grammar examples have a computed position. Read them once so each batch does not rebuild the list.
  const batched = !("point" in of);
  // Stored lists are keyed by position, so each batch starts after the last place read.
  for (let after = -1, more = true; more; ) {
    const rows = await ctx.all(
      `SELECT s.sentence_id, s.position, s.rating, s.level, ${nodeTokens} AS node_tokens, ${kana} AS kana, s.words AS tokens
       FROM ${list} s WHERE s.${column} = $1 AND s.position > $2 ORDER BY s.position ${batched ? `LIMIT ${listBatch}` : ""}`,
      key,
      after,
    );
    more = batched && rows.length === listBatch;
    if (rows.length > 0) after = Number(rows.at(-1)!.position);
    // Each of a word's tokens as [position, text, reading, lexeme], with the reading its sentence shows.
    const nodeTokensOf = rows.map((r) =>
      ((r.node_tokens as unknown[][] | null) ?? []).map(([position, text, reading, lexeme]) => ({
        sentence: Number(r.sentence_id),
        position: Number(position),
        text: str(text),
        ...(reading == null ? {} : { reading: str(reading) }),
        ...(lexeme == null ? {} : { lexeme: Number(lexeme) }),
      })),
    );
    const shown = await readTokens(ctx, nodeTokensOf.flat());
    let next = 0;
    const shownOf = nodeTokensOf.map((list) => list.map((t) => ({ ...t, shown: shown[next++] })));
    const wordReadings = (i: number): string[] => kanaReadings(
      shownOf[i]!.flatMap((token) => token.shown === undefined ? [] : [token.shown]),
      readings,
    );
    const named = (r: Row, i: number): string[] => {
      if ("lexeme" in of) return wordReadings(i);
      if (!("character" in of) || r.kana == null) return [];
      return characterReadings(of.text, str(r.kana));
    };
    rows.forEach((r, i) => {
      const rating = r.rating == null ? undefined : Math.round(Number(r.rating));
      builder.add({
        id: Number(r.sentence_id),
        ...(rating === undefined ? {} : { rating }),
        ...(r.level == null ? {} : { level: Number(r.level) as Level }),
        tie: tokenTie(Number(r.tokens)),
        readings: named(r, i),
        place: Number(r.position),
      });
    });
  }
  return new SentenceList(builder);
}

/** Read the payloads and source credits for one page of placed list items. */
export async function listDetails(ctx: QueryContext, placed: Feature[], of: ListOwner, sources: string[]): Promise<Map<string, ItemPayload>> {
  const ids = (kind: NodeListItem["kind"]) => placed.filter((f) => f.kind === kind).map((f) => f.id);
  const lexemes = [...ids("word"), ...ids("name")].map(Number);
  const sentenceIds = ids("sentence").map(Number);
  const [words, characters, summaries, sentences, models, ratingRows] = await Promise.all([
    "character" in of ? characterWordDetails(ctx, lexemes, of.character) : hits(ctx, lexemes),
    characterHits(ctx, ids("character").map(String)),
    grammarSummaries(ctx),
    markedSentences(ctx, of, sentenceIds),
    modelSources(ctx, sentenceIds),
    lexemes.length ? ctx.all("SELECT DISTINCT source_id FROM lexeme_rating WHERE lexeme_id = ANY($1::int[])", lexemes) : [],
  ]);
  const byId = new Map<number, SearchHit>(lexemes.map((id, i) => [id, words[i]!]));
  const sentenceOf = new Map(sentenceIds.map((id, i) => [id, sentences[i]!]));
  const payloads = new Map<string, ItemPayload>();
  for (const f of placed) {
    if (f.kind === "word" || f.kind === "name") {
      const word = byId.get(Number(f.id));
      if (word) payloads.set(f.key, { kind: f.kind, word });
      if (word) sources.push(word.sourceId, ...labelSources(ctx, [word.labels]));
    } else if (f.kind === "character") {
      const found = characters.get(String(f.id));
      if (found) payloads.set(f.key, { kind: "character", character: found.hit });
      if (found) sources.push(...found.sourceIds);
    } else if (f.kind === "grammar") {
      const point = summaries.get(Number(f.id));
      if (point) payloads.set(f.key, { kind: "grammar", grammar: point.summary });
      if (point) sources.push(...point.sourceIds);
    } else if (f.kind === "sentence") {
      const sentence = sentenceOf.get(Number(f.id));
      if (sentence) payloads.set(f.key, { kind: "sentence", sentence });
      if (sentence) sources.push(...sentenceSources(ctx, sentence));
    }
  }
  sources.push(...models, ...ratingRows.map((row) => str(row.source_id)));
  return payloads;
}

/** Read the selected sentences and mark any linked word or matching character. */
export async function markedSentences(ctx: QueryContext, of: ListOwner, ids: number[]): Promise<EntrySentence[]> {
  if ("character" in of) return linkedSentences(ctx, ids, (_sentence, _position, _lexeme, text) => text.includes(of.text));
  if ("sentence" in of) return linkedSentences(ctx, ids, (sentenceId, position) => of.marked.has(`${sentenceId}:${position}`));
  if ("point" in of) return linkedSentences(ctx, ids, () => false, true, of.point);
  return linkedSentences(ctx, ids, (_sentence, _position, lexeme) => lexeme === of.lexeme);
}
