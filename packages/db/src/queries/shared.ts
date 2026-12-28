import { characterRating } from "../difficulty.ts";
import type { Row } from "./context.ts";
import type { Level } from "./levels.ts";
import { ratingLevel, zipfLevel } from "./levels.ts";
import type { Feature } from "./node-list.ts";
import { listPageSize, listRelation } from "./ranking.ts";
import type { FrequencyStats } from "./stats.ts";

/** Results on one page of a search: a node's list's 16 (`listPageSize`), so every list is one length. */
export const pageSize = listPageSize;

/** The most rows a caller may ask for on one page. */
export const maxPageSize = 50;

export const str = (value: unknown) => String(value);

// No list runs to this many pages; the cap keeps the offset inside an integer.
export const maxPage = 1_000_000;

/** A page request made whole: the page a whole number from 1, the size from 1 to `maxPageSize`, `fallback` when it's no number. */
export function pageRequest(page: number, size: number, fallback = pageSize): { page: number; size: number; offset: number } {
  const p = Number.isFinite(page) ? Math.min(maxPage, Math.max(1, Math.floor(page))) : 1;
  const n = Number.isFinite(size) ? Math.min(maxPageSize, Math.max(1, Math.floor(size))) : fallback;
  return { page: p, size: n, offset: (p - 1) * n };
}

// Every string that starts with `prefix` sorts at or after it and before this.
// U+10FFFF is the last code point, so its UTF-8 bytes sort after any other's. Text columns
// collate by byte (`packages/db/src/schema.ts`).
export const prefixEnd = (prefix: string) => `${prefix}\u{10FFFF}`;

// A Han character: a kanji.
export const han = /\p{Script=Han}/u;

// Text in kana alone, with the long-vowel mark.
export const kanaOnly = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u;

export const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A Postgres regular expression that finds `text`, lowercased, as a word or a phrase of words in lowercased text:
 * "eat" in "I eat fish." and not in "great".
 */
export const phrasePattern = (text: string) => `\\m${text.trim().toLowerCase().split(/\s+/).map(escapeRegExp).join("\\W+")}\\M`;

// A gloss as search compares it to a query, in SQL: lowercased, without its notes in parentheses, so "(polite) to eat"
// is "to eat" and "water (esp. cool or cold)" is "water".
export const glossHead = (text: string) => `btrim(regexp_replace(lower(${text}), '\\s*\\([^)]*\\)\\s*', ' ', 'g'))`;

// A grammar pattern or a query as search compares them: without the wave dash that stands for what comes before, or spaces.
export const patternText = (text: string) => text.replace(/[～〜~\s]/g, "");

export function groupBy(rows: Row[], key: string): Map<number, Row[]> {
  const groups = new Map<number, Row[]>();
  for (const row of rows) {
    const id = Number(row[key]);
    const group = groups.get(id);
    if (group) group.push(row);
    else groups.set(id, [row]);
  }
  return groups;
}

// A query's `int8` embedding as pgvector reads it: over 127, the scale the build stored at.
export function isEmbedding(vector: Int8Array, dimensions: number): boolean {
  return vector.length === dimensions && vector.some((value) => value !== 0);
}

export function vectorLiteral(vector: Int8Array, dimensions: number): string {
  if (!isEmbedding(vector, dimensions)) {
    throw new RangeError(`Expected a nonzero embedding with ${dimensions} dimensions`);
  }
  return `[${Array.from(vector, (value) => value / 127).join(",")}]`;
}

// A rating and its level, when an item has one.
export const rated = (rating: number | undefined, level: (rating: number) => Level) => (rating === undefined ? {} : { rating, level: level(rating) });

// A word or a name in a node's list, from a row of its lexeme's ID, kind and rating, by how it ties to the node.
export function wordFeature(r: Row, relation: "builtFrom" | "homophone" | "sameName" | "characterWord" | "grammarWord" | "grammarUse" | "part" | "builtFromPart", place: number): Feature {
  const rating = r.rating == null ? undefined : Math.round(Number(r.rating));
  const level = rating !== undefined ? ratingLevel(rating) : r.zipf != null ? zipfLevel(Number(r.zipf)) : undefined;
  return {
    kind: r.kind === "name" ? "name" : "word",
    key: `word/${Number(r.lexeme_id)}`,
    id: Number(r.lexeme_id),
    relation,
    ...(rating === undefined ? {} : { rating }),
    ...(level === undefined ? {} : { level }),
    // A sentence's own part ties by its rarity there, which its list sets.
    tie: relation === "part" ? 0 : listRelation[relation],
    readings: [],
    place,
  };
}

// A grammar point whose explanation links the node, in a node's list (`#mentionedIn`).
export function mentionFeature(m: { id: number; rating?: number }, place: number): Feature {
  return { kind: "grammar", key: `grammar/${m.id}`, id: m.id, relation: "mentionedIn", ...rated(m.rating, ratingLevel), tie: listRelation.mentionedIn, readings: [], place };
}

// The token positions that runs of `length` tokens from `position` cover, as `sentence:position`.
export function markedPositions(runs: Row[]): Set<string> {
  const marked = new Set<string>();
  for (const run of runs) {
    for (let p = Number(run.position); p < Number(run.position) + Number(run.length); p++) marked.add(`${Number(run.sentence_id)}:${p}`);
  }
  return marked;
}

/** A character with its level's rating from its place among kanji (`characterRating`), when it has one. */
export function withRating<T extends { text: string }>(character: T, stats: FrequencyStats): T & { rating?: number } {
  const rating = characterRating(stats.kanji(character.text)?.rank);
  return rating === undefined ? character : { ...character, rating };
}
