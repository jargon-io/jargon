// Ranking and filtering for a node’s list.
import { levels, shareLevel, type Level } from "./levels.ts";
import {
diversity,
listPageSize,
lookalike,
partShare,
placementDepth,
placementWindow,
listPrior as prior,
listRelation as relation,
unratedEase,
listWeights as weights,
type ListKind,
} from "./ranking.ts";
import { toHiragana } from "./readings.ts";
import type {
EntrySense,
EntrySentence,
NodeListFacets,
NodeListFilter,
NodeListRelation
} from "./types.ts";

export { diversity,lookalike,partShare,placementDepth,placementWindow,prior,relation,unratedEase,weights };

/** The kinds of item a node's list holds: the parts of a word that have no page, the nodes around it, and its explanation. */
export type WallKind = ListKind;

/** What each kind is called in the facets, one and many. */
export const kindOrder: WallKind[] = ["explanation", "form", "grammar", "word", "name", "character", "sentence"];

/** What placement and the facets read of an item of any kind. */
export interface Ranked {
  kind: WallKind;
  key: string;
  /** Its level, 1 to 5, as its row's dots show it; none for an item with none. */
  level?: Level;
  /** How strongly it ties to the node, 0 to 1 (`tie`). */
  tie: number;
  /** The node's readings it names, for a word's or a character's reading facet; none when it's true of every reading. */
  readings: string[];
  /** Its place in its own list: the dictionary's order of senses, sentences easiest first. */
  place: number;
  /** Its rating on the Elo scale, for "easiest first"; a sense's and a form's are none. */
  rating?: number;
  /** An item larger than a row, which spans both columns: a specimen on the wall. */
  span?: boolean;
  /** One of a sentence's own parts, which its outline already shows: placed after every other item (`rankWall`). */
  part?: boolean;
  compoundOnly?: boolean;
  /** How it ties to the node, when its kind on its page doesn't say: a grammar point that links the word, not one built on it. */
  relation?: NodeListRelation;
}

/** One item of a node's list, of any kind, with what it's ranked and filtered by. */
/** How many items a page of the list holds. */
export const wallPageSize = listPageSize;

/**
 * A sentence's own part, a word, a grammar point or a kanji: 0.6 for the commonest of its kind in the sentence, rising
 * to 1 for the rarest, by the rank of its rating among the distinct ratings of its kind there; 0.8 when they share one. The parts a reader most likely stops at are the rare ones. A particle,
 * auxiliary or copula takes `relation.functionWord`, and isn't ranked.
 */
export function partTie(rank: number, of: number): number {
  // Parts that all share one rating, or a part alone, sit midway: none is rarer than another.
  return of <= 1 ? 0.8 : 0.6 + (0.4 * rank) / (of - 1);
}

/** Parts of speech that hold a sentence together, as JMdict codes them. */
export const functionPos = new Set(["prt", "aux", "aux-v", "aux-adj", "cop", "cop-da"]);

/**
 * Each of a sentence's parts of one kind with its tie (`partTie`), by the rank of its rating among the distinct ratings
 * of its kind there, the commonest 0; one with no rating ranks first. Parts of one rating share a rank, so a tie never
 * hangs on the order they're listed in.
 */
export function partTies<T>(parts: T[], rating: (part: T) => number | undefined): (part: T) => number {
  const levels = [...new Set(parts.map((p) => rating(p) ?? 0))].sort((a, b) => a - b);
  return (part: T) => partTie(levels.indexOf(rating(part) ?? 0), levels.length);
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));

/**
 * A sentence's tie, by its tokens, punctuation left out: 1 for five to ten, enough to show the node at work and short
 * enough that it's the point. Fewer tie less, 0.4 for the node alone and 0.15 more for each token up to five: 食べる。
 * says no more than the heading. More tie less too, 1 / (1 + (tokens − 10) / 8).
 */
export function tokenTie(tokens: number): number {
  if (tokens < 5) return 0.4 + 0.15 * (Math.max(1, tokens) - 1);
  return tokens <= 10 ? 1 : 1 / (1 + (tokens - 10) / 8);
}

export function sentenceTie(sentence: EntrySentence): number {
  return tokenTie(sentence.tokens.filter((t) => !t.pos?.startsWith("補助記号")).length);
}

/** A written form's tie: its Zipf value over the headword's, 0.3 with none. */
export function formTie(zipf: number | undefined, headZipf: number | undefined): number {
  return zipf !== undefined && headZipf ? clamp(zipf / headZipf) : 0.3;
}

/** How much a sense's tie falls with each sense before it in the source's order (`senseTie`). */
export const senseDecay = 0.8;

export function senseTie(sense: EntrySense, place: number, chosen: boolean): number {
  const position = senseDecay ** (sense.number === undefined ? place : sense.number - 1);
  return chosen ? 0.5 * (sense.usage?.share ?? 0) + 0.5 * position : position;
}

/**
 * A sense's score, which orders a word's senses beside its list, the first its leading sense: tie × `weights.tie` +
 * ease × `weights.ease`, as an item of the list is scored, with the level of its share of the word's sentences its
 * ease. A sense no sentence chose is seldom used: its ease is 0. `leadSenseQuery` in `dictionary.ts` scores it so too.
 */
export function senseScore(sense: EntrySense, place: number, chosen: boolean): number {
  const ease = sense.usage ? (5 - shareLevel(sense.usage.share)) / 4 : 0;
  return Math.round((weights.tie * senseTie(sense, place, chosen) + weights.ease * ease) * 1000) / 1000;
}

export function ease(item: Pick<Ranked, "kind" | "level">): number {
  return item.level === undefined ? (unratedEase[item.kind] ?? 0) : (5 - item.level) / 4;
}

export function itemScore(item: Pick<Ranked, "kind" | "level" | "tie">, page: keyof typeof prior): number {
  return weights.tie * item.tie + weights.ease * ease(item) + weights.prior * (prior[page][item.kind] ?? 0);
}

export function kanaReadings(kana: string[], readings: string[]): string[] {
  const named = new Set<string>();
  for (const k of kana) {
    const token = toHiragana(k);
    // An exact match wins; else a stem that starts exactly one reading. A stem two readings share names neither.
    const exact = readings.find((r) => toHiragana(r) === token);
    const fits = readings.filter((r) => toHiragana(r).startsWith(token) || token.startsWith(toHiragana(r)));
    const best = exact ?? (fits.length === 1 ? fits[0] : undefined);
    if (best) named.add(best);
  }
  return readings.filter((r) => named.has(r));
}

/** A filter on a node's list, as its URL gives it: `?kind=`, `?level=`, `?reading=`, and `?order=` for one kind. */
export type WallFilter = NodeListFilter;

export function matches(item: Ranked, filter: WallFilter, skip?: keyof WallFilter): boolean {
  if (skip !== "kind" && filter.kind && item.kind !== filter.kind) return false;
  if (skip !== "level" && filter.level?.length && (item.level === undefined || !filter.level.includes(item.level))) return false;
  if (skip !== "reading" && filter.reading && !item.readings.includes(filter.reading)) return false;
  return true;
}

export function jaccard(x: Set<string>, y: Set<string>): number {
  let shared = 0;
  for (const t of x) if (y.has(t)) shared++;
  const all = x.size + y.size - shared;
  return all === 0 ? 0 : shared / all;
}

/** How near two sentence items are, 0 to 1. Placement reads it for two sentences only. */
export type Nearness<T> = (a: T, b: T) => number;

/**
 * Items in the list's order: scored, then placed, a sentence's own parts after every other item. Each place goes to the
 * item whose score × `diversity` ^ n × (1 − `lookalike` × its nearness to the nearest sentence already placed) is
 * highest, where n counts the items of its kind already placed. The second factor is 1 for any item but a sentence.
 * Placement runs to `limit` places, the end of the page asked for; the rest follow in score order. Each place weighs
 * the first `placementWindow` items of each kind, so a place costs at most eight windows.
 */
export function rankWall<T extends Ranked>(items: T[], page: keyof typeof prior, limit = Infinity, near: Nearness<T> = () => 0): (T & { score: number })[] {
  // A sentence's own parts are a lower tier: placed, among themselves, after everything else.
  const rest = items.filter((i) => !i.part);
  const parts = items.filter((i) => i.part);
  if (parts.length === 0) return placeAll(items, page, limit, near);
  const first = placeAll(rest, page, limit, near);
  // One placement budget for both tiers: the parts are placed only as far as the page asked, past the first tier.
  return [...first, ...placeAll(parts, page, Math.max(0, Math.min(limit, placementDepth) - first.length), near)];
}

/** An item's score, rounded to a thousandth, as the list shows and sorts it. */
export const score = (item: Pick<Ranked, "kind" | "level" | "tie">, page: keyof typeof prior): number => Math.round(itemScore(item, page) * 1000) / 1000;

/** An item with its `score`. */
export const scored = <T extends Ranked>(item: T, page: keyof typeof prior): T & { score: number } => ({ ...item, score: score(item, page) });

type Scored = Pick<Ranked, "place" | "compoundOnly"> & { score: number };
/** Standalone uses first, then by score and position. */
export const byScore = (a: Scored, b: Scored) =>
  Number(!!a.compoundOnly) - Number(!!b.compoundOnly) || b.score - a.score || a.place - b.place;

function placeAll<T extends Ranked>(items: T[], page: keyof typeof prior, limit: number, near: Nearness<T>): (T & { score: number })[] {
  const all = items.map((item) => scored(item, page));
  const byKind = new Map<WallKind, typeof all>();
  for (const kind of kindOrder) byKind.set(kind, all.filter((i) => i.kind === kind).sort(byScore));
  const placed: typeof all = [];
  const counts = new Map<WallKind, number>();
  // The sentences placed, in order, and for each sentence weighed so far its nearness to the placed ones it has been
  // compared with: a sentence that enters a window late catches up on every one placed before it.
  const placedSentences: typeof all = [];
  const nearness = new Map<string, { value: number; seen: number }>();
  const nearestPlaced = (item: (typeof all)[number]) => {
    if (item.kind !== "sentence") return 0;
    const known = nearness.get(item.key) ?? { value: 0, seen: 0 };
    for (let i = known.seen; i < placedSentences.length; i++) known.value = Math.max(known.value, near(item, placedSentences[i]!));
    known.seen = placedSentences.length;
    nearness.set(item.key, known);
    return known.value;
  };
  // Each kind's items, best first, and a cursor past those placed from its front; an item placed from inside the window
  // is marked, not spliced out, so a deep page moves no arrays.
  const taken = new Set<object>();
  const cursors = new Map<WallKind, number>();
  const windowOf = (kind: WallKind) => {
    const queue = byKind.get(kind)!;
    let at = cursors.get(kind) ?? 0;
    while (at < queue.length && taken.has(queue[at]!)) at++;
    cursors.set(kind, at);
    const open: typeof all = [];
    for (let i = at; i < queue.length && open.length < placementWindow; i++) {
      if (!!queue[i]!.compoundOnly !== !!queue[at]!.compoundOnly) break;
      if (!taken.has(queue[i]!)) open.push(queue[i]!);
    }
    return open;
  };
  while (placed.length < Math.min(limit, placementDepth, all.length)) {
    let best: { item: (typeof all)[number]; value: number } | undefined;
    for (const kind of kindOrder) {
      const decay = diversity ** (counts.get(kind) ?? 0);
      for (const item of windowOf(kind)) {
        const value = item.score * decay * (1 - lookalike * nearestPlaced(item));
        if (!best || value > best.value) best = { item, value };
      }
    }
    const next = best!.item;
    taken.add(next);
    placed.push(next);
    counts.set(next.kind, (counts.get(next.kind) ?? 0) + 1);
    if (next.kind === "sentence") placedSentences.push(next);
  }
  const rest = [...byKind.values()].flat().filter((i) => !taken.has(i)).sort(byScore);
  return [...placed, ...rest];
}

/**
 * The list a filter leaves, in the order it asks for. The facets narrow the items first and placement runs on what's
 * left, so an item the filter hides never lowers one it shows. "Easiest first" puts items with no rating last, in
 * their order. An order other than rank takes one kind: with no kind it's ignored. `limit` is the end of the page asked.
 */
export function filterWall<T extends Ranked>(items: T[], filter: WallFilter, page: keyof typeof prior, limit = Infinity, near?: Nearness<T>): (T & { score: number })[] {
  const kept = items.filter((item) => matches(item, filter));
  const all = () => kept.map((item) => scored(item, page));
  // The parts' tier holds in every order: a sentence's own parts come after the rest.
  const tier = (a: Ranked, b: Ranked) => Number(!!a.part) - Number(!!b.part);
  if (filter.kind && filter.order === "source") return all().sort((a, b) => tier(a, b) || a.place - b.place);
  // A kind with no rating, a form, is easiest first by its level.
  const ease = (i: Ranked) => i.rating ?? (i.level === undefined ? Infinity : i.level);
  if (filter.kind && filter.order === "easy") return all().sort((a, b) => tier(a, b) || ease(a) - ease(b) || a.place - b.place);
  return rankWall(kept, page, limit, near);
}

/**
 * Each facet's values and how many items each leaves with the other facets as set, and how many the facet leaves
 * cleared (`all`): the kinds, the levels and the node's readings. A value that leaves none is left out.
 */
export function facetCounts(items: Ranked[], filter: WallFilter, readings: string[]): NodeListFacets {
  const facet = <V extends string | number>(key: "kind" | "level" | "reading", values: readonly V[], of: (item: Ranked) => readonly V[]) => {
    const pool = items.filter((i) => matches(i, filter, key));
    const counts = new Map<V, number>();
    for (const item of pool) for (const v of of(item)) counts.set(v, (counts.get(v) ?? 0) + 1);
    return { all: pool.length, values: values.flatMap((value) => (counts.has(value) ? [{ value, count: counts.get(value)! }] : [])) };
  };
  return {
    kind: facet("kind", kindOrder, (i) => [i.kind]),
    level: facet("level", levels, (i) => (i.level === undefined ? [] : [i.level])),
    reading: facet("reading", readings, (i) => i.readings),
  };
}
