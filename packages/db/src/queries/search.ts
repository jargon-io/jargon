import { translationKey } from "../translations.ts";
import { characterHits, characterTexts } from "./character.ts";
import type { QueryContext } from "./context.ts";
import { grammarSummaries } from "./grammar.ts";
import type { Level } from "./levels.ts";
import { levels, ratingLevel } from "./levels.ts";
import { characterMatches, wordMatches } from "./lexeme-search.ts";
import { markQuery, queryPositions } from "./marks.ts";
import { listFilter } from "./node-list.ts";
import type { Candidate } from "./ranking.ts";
import { merge, rank, uncrowd } from "./ranking.ts";
import { wordsByReading } from "./readings.ts";
import { katakanaToHiragana, romajiToHiragana } from "./romaji.ts";
import { meaningMatches } from "./semantic-search.ts";
import type { SentenceMatch } from "./sentence-index.ts";
import { grammarMatches, sentenceMatches } from "./sentence-search.ts";
import { linkedSentences, modelSources } from "./sentence.ts";
import { pageRequest, pageSize, str } from "./shared.ts";
import { selectSources } from "./source.ts";
import type { EntrySentence, NodeListFacets, NodeListFilter, ResultKind, ResultMatch, ScoreParts, SearchResponse, SearchResult } from "./types.ts";
import { labelSources, sentenceSources } from "./usage.ts";
import type { Ranked } from "./wall.ts";
import { matches } from "./wall.ts";
import { hits } from "./word.ts";

/**
 * Candidates a search takes from each of its routes, by the route's own order, before it ranks them: the list it pages
 * through and counts. The same for every page, so a page never repeats or skips a row of another.
 */
export const searchCandidates = 500;

/** Characters a query may have for search to list each of its kanji. */
export const queryCharacters = 4;

/** Words, grammar points and sentences a search takes from the semantic index. */
export const meaningWords = 40;

export const meaningGrammar = 5;

export const meaningSentences = 10;

/** What one route of a search found: its candidates, up to its limit. */
export interface RouteMatches {
  candidates: (Candidate & { meaningSense?: string; translationKey?: string })[];
}

export type RankedCandidate = RouteMatches["candidates"][number] & { score: ScoreParts };

/**
 * Sentence matches found more than one way, each sentence once and exact where any way was: whole matches first, then
 * the easiest by rating, the first `limit`.
 */
export function strongest(matches: SentenceMatch[], limit: number): SentenceMatch[] {
  const byId = new Map<number, SentenceMatch>();
  for (const m of matches) {
    const seen = byId.get(m.id);
    if (!seen || (m.exact && !seen.exact)) byId.set(m.id, m);
  }
  return [...byId.values()]
    .sort((a, b) => Number(b.exact) - Number(a.exact) || (a.rating ?? Infinity) - (b.rating ?? Infinity) || a.id - b.id)
    .slice(0, limit);
}

export function distinctTranslations<T>(items: T[], first: (item: T) => string | undefined): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const text = first(item);
    if (text === undefined) return true;
    const key = translationKey(text);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The facets of a search that counts none. */
export const unfaceted: NodeListFacets = { kind: { all: 0, values: [] }, level: { all: 0, values: [] }, reading: { all: 0, values: [] } };

/** The kinds a search lists, in the facets' order (`kindOrder`): a name is a word of a crowded kind. */
export const searchKinds = ["grammar", "word", "name", "character", "sentence"] as const;

/**
 * A search result as its facets read it: its kind, a name its own; its level, the one its row's dots show, cut from
 * the rating the row takes; and the query's readings it names. It ties to nothing, so `tie` and `place` are 0.
 */
export function searchFeature(c: Candidate, readings: string[] = []): Ranked {
  const own = c.ownRating ?? c.features.rating;
  const level = c.kind === "sentence" ? (c.level as Level | undefined) : own === undefined ? undefined : ratingLevel(own);
  return {
    kind: c.crowded === "name" ? "name" : c.kind,
    key: `${c.kind}/${c.id}`,
    ...(level === undefined ? {} : { level }),
    tie: 0,
    readings,
    place: 0,
  };
}

/** The filter a search asks for, made whole: a kind it lists, levels from 1 to 5 and a reading it offers. It takes no order. */
export function searchFilter(wanted: NodeListFilter, readings: string[]): NodeListFilter {
  const { kind, level, reading } = listFilter(wanted, readings);
  const listed = searchKinds.find((k) => k === kind);
  return { ...(listed ? { kind: listed } : {}), ...(level ? { level } : {}), ...(reading ? { reading } : {}) };
}

/**
 * A search's facets: each value with how many results the list would hold with it set and the other facets as they
 * are, and `all` with the facet cleared. Each level counts that level alone. `count` cuts names as the list cuts them.
 * A value that would list nothing isn't offered.
 */
export function searchFacets(filter: NodeListFilter, readings: string[], count: (filter: NodeListFilter) => number): NodeListFacets {
  const facet = <V extends string | number>(values: readonly V[], select: (value?: V) => NodeListFilter) => {
    return {
      all: count(select()),
      values: values.flatMap((value) => {
        const n = count(select(value));
        return n > 0 ? [{ value, count: n }] : [];
      }),
    };
  };
  return {
    kind: facet(searchKinds, (kind) => ({ ...filter, kind })),
    level: facet(levels, (level) => ({ ...filter, level: level === undefined ? undefined : [level] })),
    reading: facet(readings, (reading) => ({ ...filter, reading })),
  };
}

/**
 * One ranked list of what `query` matches, of every kind: words, characters, grammar points and sentences, by their
 * text, and, with `vector`, the query's `int8` embedding, by their meaning in the semantic index. Each route finds
 * candidates (`#wordMatches`, `#characterMatches`, `#grammarMatches`, `#sentenceMatches`, `#meaningMatches`), a node
 * found by more than one is one candidate, and `rank` in `ranking.ts` orders them by one score. Returns one page of
 * `size` results, and the count of them all.
 *
 * `filter` narrows the list as a node's list is narrowed: by kind, a name its own kind; by level, the
 * one its row's dots show; and by reading (`#searchReadings`). Each facet counts what its values would list, over the
 * candidates already ranked. A kind one query can match by the hundreds, a name, lists its first few among the rest
 * (`uncrowd`), and every one with `?kind=name`. A list no facet narrows, as a homepage's theme, takes `faceted`
 * false: it reads no readings and counts nothing.
 */
export async function searchDataset(ctx: QueryContext, query: string, page = 1, size = pageSize, vector?: Int8Array, wanted: NodeListFilter = {}, faceted = true): Promise<SearchResponse> {
  const requested = pageRequest(page, size);
  // Postgres takes no NUL in text.
  const q = query.replaceAll("\0", "").trim();
  if (!q) {
    return {
      query: q,
      results: [],
      page: { page: requested.page, size: requested.size, total: 0 },
      filter: {},
      facets: unfaceted,
      sources: selectSources(ctx),
    };
  }
  const found = await ranked(ctx, q, searchCandidates, vector);
  const readings = faceted ? await searchReadings(ctx, q, found) : { values: [], of: new Map<RankedCandidate, string[]>() };
  const items = found.map((candidate) => ({ candidate, ...searchFeature(candidate, readings.of.get(candidate)) }));
  // A reading no result names narrows to nothing: it's neither offered nor kept.
  const filter = searchFilter(wanted, readings.values);
  const listed = (f: NodeListFilter): RankedCandidate[] => {
    const kept = items.filter((i) => matches(i, f)).map((i) => i.candidate);
    return f.kind === "name" ? kept : uncrowd(kept).listed;
  };
  const filtered = listed(filter);
  const total = filtered.length;
  // A page past the last answers as the last page.
  const paged = pageRequest(Math.min(requested.page, Math.max(1, Math.ceil(total / requested.size))), requested.size);
  const shown = filtered.slice(paged.offset, paged.offset + paged.size);
  const rendered = await results(ctx, q, shown, found);
  const sourceIds = new Set(rendered.flatMap((r) => r.sourceIds));
  // The models behind the page, which the footer names: the sentences' analyzer and verdicts, and the one whose
  // vectors found a result by meaning.
  for (const id of await modelSources(ctx, shown.filter((c) => c.kind === "sentence").map((c) => c.id))) sourceIds.add(id);
  if (ctx.semanticIndex && shown.some((c) => c.features.similarity !== undefined)) sourceIds.add(ctx.semanticIndex.sourceId);
  return {
    query: q,
    results: rendered.map((r) => r.result),
    page: { page: paged.page, size: paged.size, total },
    filter,
    facets: faceted ? searchFacets(filter, readings.values, (f) => listed(f).length) : unfaceted,
    sources: selectSources(ctx, [...sourceIds]),
  };
}

/**
 * The candidates `search` lists for `q`, in rank order, each with its features and score: every one found, before
 * the crowded kinds are cut. Each route keeps its `limit` most likely; what a route leaves out isn't counted.
 */
export async function ranked(ctx: QueryContext, q: string, limit: number, vector?: Int8Array): Promise<RankedCandidate[]> {
  const routes = await Promise.all([
    wordMatches(ctx, q, limit),
    characterMatches(ctx, q, limit),
    grammarMatches(ctx, q),
    sentenceMatches(ctx, q, limit),
    vector && ctx.semanticIndex ? meaningMatches(ctx, vector) : { candidates: [] },
  ]);
  const merged = await characterMeanings(ctx, merge(routes.flatMap((r) => r.candidates)));
  // Of sentences found by meaning alone whose listed translations read the same, the highest ranked is kept.
  const keys = new Set<string>();
  return rank(merged).filter((c) => {
    if (c.translationKey === undefined) return true;
    if (keys.has(c.translationKey) && !c.features.text) return false;
    keys.add(c.translationKey);
    return true;
  });
}

/**
 * The readings a search's reading facet offers, and the one each word names. A query of one kanji offers the kanji's
 * on and kun readings, as its page does, and a word with a written form that uses it names the one that form reads
 * it by (`wordsByReading`). Any other query offers none, and `?reading=` on it narrows nothing: what a reading
 * filter is for a query that isn't one kanji is undecided. A name, a character, a grammar point and a
 * sentence name none. One read of the words' forms, and one of the kanji's readings.
 */
export async function searchReadings(ctx: QueryContext, q: string, found: RankedCandidate[]): Promise<{ values: string[]; of: Map<RankedCandidate, string[]> }> {
  const words = found.filter((c) => c.kind === "word");
  const of = new Map<RankedCandidate, string[]>();
  if (words.length === 0) return { values: [], of };
  const kanji = [...q].length === 1 ? found.find((c) => c.kind === "character" && c.features.text?.route === "character" && c.features.text.how === "exact") : undefined;
  if (!kanji) return { values: [], of };
  const [readingRows, formRows] = await Promise.all([
    ctx.all(
      `SELECT text FROM character_reading WHERE codepoint = $1 AND type IN ('on', 'kun')
       ORDER BY language, CASE type WHEN 'on' THEN 0 ELSE 1 END, position, source_id`,
      kanji.id,
    ),
    // Each word's first written form that uses the kanji, and the first reading of the forms that use it, as the
    // kanji's page reads them (`#characterWords`).
    ctx.all(
      `SELECT ids.lexeme_id, (
         SELECT f.text FROM written_form f JOIN written_form_character wc ON wc.written_form_id = f.id AND wc.codepoint = $1
         WHERE f.lexeme_id = ids.lexeme_id ORDER BY f.position LIMIT 1
       ) AS form, (
         SELECT r.text FROM written_form f JOIN written_form_character wc ON wc.written_form_id = f.id AND wc.codepoint = $1
         JOIN reading_form rf ON rf.written_form_id = f.id JOIN reading r ON r.id = rf.reading_id
         WHERE f.lexeme_id = ids.lexeme_id ORDER BY f.position, r.position LIMIT 1
       ) AS reading
       FROM unnest($2::int[]) ids(lexeme_id)`,
      kanji.id,
      words.map((c) => c.id),
    ),
  ]);
  const values = [...new Set(readingRows.map((r) => str(r.text)))];
  const byId = new Map(words.map((c) => [c.id, c]));
  const holders = formRows.filter((r) => r.form != null).map((r) => ({
    candidate: byId.get(Number(r.lexeme_id))!,
    headword: str(r.form),
    ...(r.reading == null ? {} : { reading: str(r.reading) }),
  }));
  for (const group of wordsByReading(q, values, holders)) {
    if (group.reading !== undefined) for (const w of group.words) of.set(w.candidate, [group.reading]);
  }
  return { values: values.filter((v) => [...of.values()].some((r) => r.includes(v))), of };
}

// Each character candidate with the similarity of the word written with it alone, when search by meaning found one:
// the index has no vector of a character.
export async function characterMeanings(ctx: QueryContext, candidates: RouteMatches["candidates"]): Promise<RouteMatches["candidates"]> {
  const characters = candidates.filter((c) => c.kind === "character");
  const near = new Map(candidates.flatMap((c) => (c.kind === "word" && c.features.similarity !== undefined ? [[c.id, c.features.similarity]] : [])));
  if (characters.length === 0 || near.size === 0) return candidates;
  const rows = await ctx.all(
    `SELECT c.codepoint, f.lexeme_id FROM character c JOIN written_form f ON f.text = c.text
     WHERE c.codepoint = ANY($1::int[]) AND f.lexeme_id = ANY($2::int[])`,
    characters.map((c) => c.id),
    [...near.keys()],
  );
  for (const r of rows) {
    const c = characters.find((x) => x.id === Number(r.codepoint))!;
    const similarity = near.get(Number(r.lexeme_id))!;
    if (similarity > (c.features.similarity ?? -1)) c.features.similarity = similarity;
  }
  return candidates;
}

/**
 * Ranked candidates as rows a search lists, in order, each with the sources it shows and its rating, which the row's
 * level is cut from. A listed sentence has the query's match marked, as an entry's list marks its word: the tokens
 * that spell the text it matched, and those of a word or grammar point the query names exactly anywhere in `ranked`.
 */
export async function results(ctx: QueryContext,
  q: string,
  shown: (Candidate & { score: ScoreParts; meaningSense?: string })[],
  ranked: Candidate[],
): Promise<{ result: SearchResult; sourceIds: string[] }[]> {
  const ids = (kind: ResultKind) => shown.filter((c) => c.kind === kind).map((c) => c.id);
  const [words, characters, grammar, sentences] = await Promise.all([
    hits(ctx, ids("word")),
    characterTexts(ctx, ids("character")).then(async (texts) => {
      const hits = await characterHits(ctx, [...texts.values()]);
      return new Map([...texts].flatMap(([codepoint, text]) => (hits.has(text) ? [[codepoint, hits.get(text)!] as const] : [])));
    }),
    grammarSummaries(ctx),
    searchSentences(ctx, q, shown.filter((c) => c.kind === "sentence"), ranked),
  ]);
  const wordById = new Map(ids("word").map((id, i) => [id, words[i]!]));
  const characterById = characters;
  const sentenceById = new Map(ids("sentence").map((id, i) => [id, sentences[i]!]));
  return shown.flatMap((c): { result: SearchResult; sourceIds: string[] }[] => {
    const { text, similarity } = c.features;
    const match: ResultMatch = {
      ...(text ? { text } : {}),
      ...(similarity === undefined ? {} : { meaning: { similarity: Math.round(similarity * 1000) / 1000, ...(c.meaningSense ? { sense: c.meaningSense } : {}) } }),
      score: c.score,
    };
    // A row's level is its own rating's, the one its page shows: a sentence's rounded, as its page and its curve round
    // it, and a word's or a kanji's as it is, as theirs cut it, so a row is on the same side of a cut as its page.
    const own = c.ownRating ?? c.features.rating;
    const rated = own === undefined ? {} : { rating: c.kind === "sentence" ? Math.round(own) : own };
    if (c.kind === "word") {
      const word = wordById.get(c.id)!;
      return [{ result: { kind: "word", word, match, ...rated }, sourceIds: [word.sourceId, ...labelSources(ctx, [word.labels])] }];
    }
    if (c.kind === "character") {
      const found = characterById.get(c.id);
      return found ? [{ result: { kind: "character", character: found.hit, match, ...rated }, sourceIds: found.sourceIds }] : [];
    }
    if (c.kind === "grammar") {
      const point = grammar.get(c.id);
      return point ? [{ result: { kind: "grammar", grammar: point.summary, match, ...rated }, sourceIds: point.sourceIds }] : [];
    }
    const sentence = sentenceById.get(c.id)!;
    return [{ result: { kind: "sentence", sentence, match, ...rated }, sourceIds: sentenceSources(ctx, sentence) }];
  });
}

/**
 * The sentences search lists, in order, with the query's match marked: for a sentence found inside its text, the
 * tokens that spell the query, or the tokens whose readings spell the kana of a romaji query; and in any sentence, the tokens and spans of the
 * words and the pieces of the grammar points the query matches exactly (a spelling, a reading, a first sense's gloss, a
 * pattern),
 * so `eat` marks 食べた in a sentence found by its translation. A sentence that is the whole query has nothing marked.
 */
export async function searchSentences(ctx: QueryContext, q: string, shown: Candidate[], ranked: Candidate[]): Promise<EntrySentence[]> {
  if (shown.length === 0) return [];
  const ids = shown.map((c) => c.id);
  // An exact gloss in a later sense, such as やる's "to eat", names another word first: it marks nothing.
  const exact = (kind: ResultKind) =>
    ranked.filter((c) => c.kind === kind && c.features.text?.how === "exact" && !c.features.text.position).map((c) => c.id);
  const lexemeSet = new Set(exact("word"));
  const sentences = await linkedSentences(ctx, ids, (_id, _position, lexeme) => lexeme !== undefined && lexemeSet.has(lexeme));
  const hiragana = /^[\x20-\x7e]+$/.test(q) ? romajiToHiragana(q) : undefined;
  const needle = hiragana ?? q;
  const partial = (i: number) => {
    const how = shown[i]!.features.text;
    return how?.route === "sentence" && how.how === "contains";
  };
  // A romaji query marks the tokens whose readings spell it, read as the index read them: the analyzer's, which a
  // sentence's furigana may differ from (`#shownReadings`). A token's reading spells its kana, so this marks the kana
  // the text holds too.
  const analyzerReadings = new Map(
    (hiragana === undefined || !shown.some((_, i) => partial(i))
      ? []
      : await ctx.all(
          "SELECT sentence_id, position, surface, reading FROM sentence_token WHERE sentence_id = ANY($1::int[])",
          ids.filter((_, i) => partial(i)),
        )
    ).map((t) => [`${Number(t.sentence_id)}:${Number(t.position)}`, katakanaToHiragana(str(t.reading ?? t.surface))]),
  );
  return sentences.map((sentence, i) => {
    if (!partial(i)) return sentence;
    const tokens = markQuery(sentence.tokens, needle);
    if (hiragana === undefined) return { ...sentence, tokens };
    const readings = queryPositions(
      sentence.tokens.map((t, p) => ({ text: analyzerReadings.get(`${ids[i]}:${p}`) ?? t.text })),
      hiragana,
    );
    return { ...sentence, tokens: tokens.map((t, p) => (readings.has(p) ? markQuery([t], t.text)[0]! : t)) };
  });
}
