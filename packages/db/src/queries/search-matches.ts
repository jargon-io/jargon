import { translationKey } from "../translations.ts";
import type { Candidate } from "./ranking.ts";
import type { SentenceMatch } from "./sentence-index.ts";
import type { ScoreParts } from "./types.ts";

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
