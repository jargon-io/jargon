// Every sentence of a word, a character or a grammar point, as its node's list reads them (`wall.ts`'s `Ranked`), with
// no object for a sentence: each one's ID, rating, level, tie and readings are numbers in arrays, 18 bytes a
// sentence. は has 238,000 sentences, which took 58 MB as an object each, and a request copied and sorted them all; a
// request now counts the facets in one pass over the arrays and makes objects for the sentences its page may show.
import { levels, type Level } from "./levels.ts";
import type { listPrior } from "./ranking.ts";
import type { NodeListFacets, NodeListFilter, NodeListRelation } from "./types.ts";
import { kindOrder, score, type Ranked, type WallKind } from "./wall.ts";

/** A sentence in a node's list, as the list ranks and filters it. */
export type SentenceFeature = Ranked & { kind: "sentence"; relation: NodeListRelation; id: number };

/** One sentence as the dataset lists it for its node: its place there, the node's readings it names, and its tie. */
export interface ListedSentence {
  id: number;
  place: number;
  rating?: number;
  level?: Level;
  tie: number;
  readings: string[];
  compoundOnly?: boolean;
}

/** How many of a list's sentences each facet's values leave, to add to the counts of its other items (`addFacets`). */
export interface FacetTally {
  kind: number;
  level: { all: number; counts: Map<Level, number> };
  reading: { all: number; counts: Map<string, number> };
}

const noRating = -(2 ** 31);

/** Takes a node's sentences as they're read, some at a time, and holds a number for each fact of each. */
export class SentenceListBuilder {
  readonly ids: number[] = [];
  readonly places: number[] = [];
  readonly ratings: number[] = [];
  readonly levels: number[] = [];
  readonly ties: number[] = [];
  readonly named: number[] = [];
  readonly scores: number[] = [];
  readonly words: number;
  readonly readings: string[];
  readonly #bit: Map<string, number>;
  readonly #page: keyof typeof listPrior;

  /** For a node with `readings`, on a page of kind `page`, which sets what a sentence scores. */
  constructor(readings: string[], page: keyof typeof listPrior) {
    this.readings = readings;
    this.words = Math.max(1, Math.ceil(readings.length / 32));
    this.#bit = new Map(readings.map((r, i) => [r, i]));
    this.#page = page;
  }

  add(s: ListedSentence): void {
    this.ids.push(s.id);
    this.places.push(s.place);
    this.ratings.push(s.rating ?? noRating);
    this.levels.push(s.level ?? 0);
    this.ties.push(s.tie);
    const at = this.named.length;
    for (let w = 0; w < this.words; w++) this.named.push(0);
    for (const r of s.readings) {
      const i = this.#bit.get(r);
      if (i !== undefined) this.named[at + (i >> 5)]! |= 1 << (i & 31);
    }
    const points = score({ kind: "sentence", tie: s.tie, ...(s.level === undefined ? {} : { level: s.level }) }, this.#page);
    // Scores range from 0 to 1000. Give compound-only examples their own runs below that range.
    this.scores.push(points - (s.compoundOnly ? 1001 : 0));
  }
}

/** A node's sentences, in the order the dataset lists them: easiest first. */
export class SentenceList {
  readonly count: number;
  readonly #readings: string[];
  readonly #ids: Int32Array;
  // Each sentence's place, when they aren't 1, 2, 3 and on, as the dataset numbers them.
  readonly #places: Int32Array | undefined;
  // A sentence with no rating has `noRating`, and level 0.
  readonly #ratings: Int32Array;
  readonly #levels: Int8Array;
  // Each sentence's tie, as its place among the ties there are: a tie is set by a count of tokens, so they're few.
  readonly #ties: Uint8Array | Float64Array;
  readonly #tieValues: number[];
  // The node's readings a sentence names, a bit each, `#words` numbers a sentence.
  readonly #named: Uint32Array;
  readonly #words: number;
  // The sentences best first: by score, then by place (`byScore`).
  readonly #best: Int32Array;
  readonly #compoundOnly: Uint8Array;
  // The sentences easiest first, by rating and then by place, when that isn't the order they're in.
  readonly #easiest: Int32Array | undefined;
  // The sentences by place, when that isn't the order they're in.
  readonly #byPlace: Int32Array | undefined;

  /** The sentences `add` was given, in that order. */
  constructor({ ids, places, ratings, levels: sentenceLevels, ties, named, scores, words, readings }: SentenceListBuilder) {
    this.count = ids.length;
    this.#readings = readings;
    this.#ids = Int32Array.from(ids);
    this.#places = places.every((place, i) => place === i + 1) ? undefined : Int32Array.from(places);
    this.#ratings = Int32Array.from(ratings);
    this.#levels = Int8Array.from(sentenceLevels);
    const tieValues = [...new Set(ties)];
    const few = tieValues.length <= 256;
    const tieAt = new Map(tieValues.map((tie, i) => [tie, i]));
    this.#tieValues = few ? tieValues : [];
    this.#ties = few ? Uint8Array.from(ties, (tie) => tieAt.get(tie)!) : Float64Array.from(ties);
    this.#named = Uint32Array.from(named, (bits) => bits >>> 0);
    this.#words = words;
    this.#compoundOnly = Uint8Array.from(scores, (s) => Number(s < 0));
    const ease = (i: number) => (ratings[i] === noRating ? Infinity : ratings[i]!);
    const sorted = (before: (a: number, b: number) => boolean) => ids.every((_, i) => i === 0 || !before(i, i - 1));
    const order = (compare: (a: number, b: number) => number) => Int32Array.from(ids.keys()).sort((a, b) => compare(a, b) || a - b);
    const byPlace = (a: number, b: number) => places[a]! - places[b]!;
    // Infinity less Infinity is no number: two sentences with no rating go by their place.
    const byEase = (a: number, b: number) => ease(a) - ease(b) || byPlace(a, b);
    // The dataset lists a node's sentences by their place, easiest first: the two orders are read off as they are.
    this.#byPlace = sorted((a, b) => byPlace(a, b) < 0) ? undefined : order(byPlace);
    this.#easiest = sorted((a, b) => byEase(a, b) < 0) ? undefined : order(byEase);
    // Best first: the scores are a few values, so each sentence goes to its score's run, in the order of their places.
    const inOrder = this.#byPlace ?? Int32Array.from(ids.keys());
    const runs = new Map<number, number>();
    for (const s of scores) runs.set(s, (runs.get(s) ?? 0) + 1);
    let at = 0;
    for (const s of [...runs.keys()].sort((a, b) => b - a)) {
      const length = runs.get(s)!;
      runs.set(s, at);
      at += length;
    }
    this.#best = new Int32Array(ids.length);
    for (const i of inOrder) {
      const to = runs.get(scores[i]!)!;
      this.#best[to] = i;
      runs.set(scores[i]!, to + 1);
    }
  }

  /** True when a sentence names the node's reading `reading`. */
  names(reading: string): boolean {
    const i = this.#readings.indexOf(reading);
    if (i < 0) return false;
    for (let at = i >> 5; at < this.#named.length; at += this.#words) if (this.#named[at]! & (1 << (i & 31))) return true;
    return false;
  }

  /** What tells whether a sentence passes `filter`, but for the facet `skip` (`matches` in `wall.ts`). */
  #passes(filter: NodeListFilter, skip?: keyof NodeListFilter): (i: number) => boolean {
    if (skip !== "kind" && filter.kind && filter.kind !== "sentence") return () => false;
    const wanted = skip !== "level" && filter.level?.length ? new Set<number>(filter.level) : undefined;
    const reading = skip !== "reading" && filter.reading ? this.#readings.indexOf(filter.reading) : undefined;
    if (reading !== undefined && reading < 0) return () => false;
    return (i) =>
      (wanted === undefined || wanted.has(this.#levels[i]!)) &&
      (reading === undefined || (this.#named[i * this.#words + (reading >> 5)]! & (1 << (reading & 31))) !== 0);
  }

  /** How many sentences `filter` keeps. */
  kept(filter: NodeListFilter): number {
    const passes = this.#passes(filter);
    let kept = 0;
    for (let i = 0; i < this.count; i++) if (passes(i)) kept++;
    return kept;
  }

  /** The sentences each facet's values leave with the other facets as `filter` sets them, as `facetCounts` counts items. */
  tally(filter: NodeListFilter): FacetTally {
    const [kind, level, reading] = [this.#passes(filter, "kind"), this.#passes(filter, "level"), this.#passes(filter, "reading")];
    const tally: FacetTally = { kind: 0, level: { all: 0, counts: new Map() }, reading: { all: 0, counts: new Map() } };
    const byLevel = new Int32Array(8);
    const byReading = new Int32Array(this.#readings.length);
    for (let i = 0; i < this.count; i++) {
      if (kind(i)) tally.kind++;
      if (level(i)) {
        tally.level.all++;
        byLevel[this.#levels[i]!]!++;
      }
      if (reading(i)) {
        tally.reading.all++;
        for (let r = 0; r < byReading.length; r++) if (this.#named[i * this.#words + (r >> 5)]! & (1 << (r & 31))) byReading[r]!++;
      }
    }
    for (const l of levels) if (byLevel[l]! > 0) tally.level.counts.set(l, byLevel[l]!);
    this.#readings.forEach((r, i) => byReading[i]! > 0 && tally.reading.counts.set(r, byReading[i]!));
    return tally;
  }

  #feature(i: number): SentenceFeature {
    const id = this.#ids[i]!;
    const rating = this.#ratings[i]!;
    const level = this.#levels[i]!;
    return {
      kind: "sentence",
      key: `sentence/${id}`,
      id,
      relation: "sentence",
      compoundOnly: this.#compoundOnly[i] === 1,
      ...(rating === noRating ? {} : { rating }),
      ...(level === 0 ? {} : { level: level as Level }),
      tie: this.#tieValues.length > 0 ? this.#tieValues[this.#ties[i]!]! : this.#ties[i]!,
      readings: this.#readings.filter((_, r) => this.#named[i * this.#words + (r >> 5)]! & (1 << (r & 31))),
      place: this.#places ? this.#places[i]! : i + 1,
    };
  }

  /** The sentences `filter` keeps from `from` up to `to`, counted along `order`, or along their own order with none. */
  #slice(filter: NodeListFilter, order: Int32Array | undefined, from: number, to: number): SentenceFeature[] {
    const passes = this.#passes(filter);
    const found: SentenceFeature[] = [];
    let seen = 0;
    for (let at = 0; at < this.count && seen < to; at++) {
      const i = order ? order[at]! : at;
      if (!passes(i)) continue;
      if (seen >= from) found.push(this.#feature(i));
      seen++;
    }
    return found;
  }

  /** The best `limit` of the sentences `filter` keeps, best first: by score, then by place. */
  best(filter: NodeListFilter, limit: number): SentenceFeature[] {
    return this.#slice(filter, this.#best, 0, limit);
  }

  /** The sentences `filter` keeps from `from` up to `to`, easiest first by rating, unrated last, or in the dataset's order. */
  ordered(filter: NodeListFilter, order: "easy" | "source", from: number, to: number): SentenceFeature[] {
    return this.#slice(filter, order === "easy" ? this.#easiest : this.#byPlace, from, to);
  }
}

/** `facets`, counted over a list's other items, with its sentences' `tally` added. `readings` are the node's. */
export function addFacets(facets: NodeListFacets, tally: FacetTally, readings: string[]): NodeListFacets {
  const add = <V extends string | number>(facet: { all: number; values: { value: V; count: number }[] }, all: number, counts: Map<V, number>, values: readonly V[]) => ({
    all: facet.all + all,
    values: values.flatMap((value) => {
      const count = (facet.values.find((v) => v.value === value)?.count ?? 0) + (counts.get(value) ?? 0);
      return count > 0 ? [{ value, count }] : [];
    }),
  });
  return {
    kind: add<WallKind>(facets.kind, tally.kind, new Map(tally.kind > 0 ? [["sentence", tally.kind]] : []), kindOrder),
    level: add<Level>(facets.level, tally.level.all, tally.level.counts, levels),
    reading: add<string>(facets.reading, tally.reading.all, tally.reading.counts, readings),
  };
}
