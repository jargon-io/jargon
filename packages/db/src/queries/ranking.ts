// How search ranks what it finds: one score per result, of any kind, by any route. The weights are here and nowhere
// else.
import { zipfRating } from "./levels.ts";
import type { CrowdedKind, ResultKind, ScoreParts, TextMatch } from "./types.ts";
export { characterRating } from "./levels.ts";

/**
 * A character's rating for ranking, from its frequency rank among kanji: the 100th most common rates as a word at
 * Zipf 5.5 does, and each tenfold rank after it one Zipf rarer. Its row's level is cut from `characterRating`, which
 * spreads the kanji over the five levels; this one keeps a kanji's place against words in search where it was.
 */
export function characterSearchRating(rank: number | undefined): number | undefined {
  if (rank === undefined) return undefined;
  return zipfRating(5.5 - Math.log10(Math.max(1, rank) / 100));
}

/**
 * score = text × `weights.text` + meaning × `weights.meaning` + common × `weights.common` − `weights.dated` when dated.
 *
 * - text, 0 to 1: how well the query matches the node's own text, from `textStrength` by route and how, less
 *   `positionStep` for each sense before the one whose gloss matched, or each meaning before a character's that did.
 * - meaning, 0 to 1: how near the query the semantic index puts the node, its cosine similarity scaled by its kind's
 *   `meaningScale`. A character, which the index has no vector of, takes the similarity of the word written with it
 *   alone, when search by meaning found that word.
 * - common, 0 to 1: how common and easy the node is, from its rating on the dataset's Elo scale
 *   (`packages/db/src/difficulty.ts`), which a word takes from its Zipf value, else its level, else its uses in the
 *   sentences; a grammar point from its level; a sentence from its words and grammar. A character takes it from its
 *   frequency rank among kanji. It's `commonShare.rating` of that, `commonShare.level` for a word's easiest level,
 *   `commonShare.flag` for JMdict's common flag and `commonShare.sentences` for how many sentences list the word.
 *   Words that share a spelling share its Zipf value: the level and the sentences tell 人【ひと】 (N5) from 人【じん】 (N1).
 * - dated: an archaic, obsolete or rare word, one matched by a rare, outdated or search-only spelling, or a character
 *   no counted word is written with.
 */
export const weights = {
  text: 0.4,
  meaning: 0.25,
  common: 0.35,
  dated: 0.1,
} as const;

/** How much a text match counts, by route and how it matched. A route missing a how doesn't match that way. */
export const textStrength: Record<TextMatch["route"], Partial<Record<TextMatch["how"], number>>> = {
  // A word's written form or its kana.
  spelling: { exact: 1, prefix: 0.6 },
  reading: { exact: 1, prefix: 0.6 },
  // A word's kana, spelled in romaji. Below an exact gloss, so an English word that also spells kana, such as "same",
  // finds its gloss first.
  romaji: { exact: 0.75, prefix: 0.55 },
  // An English gloss of a word: the whole gloss, or a phrase in it.
  gloss: { exact: 0.9, contains: 0.55 },
  // A character: the query is it, or it's one of the query's kanji.
  character: { exact: 1, part: 0.4 },
  // A character's English meaning, or its on or kun reading.
  meaning: { exact: 0.85, contains: 0.45 },
  "character-reading": { exact: 0.7 },
  // A grammar point's pattern, without its ～.
  pattern: { exact: 1, prefix: 0.6, contains: 0.5 },
  // A phrase in the first sentence of a grammar point's explanation.
  explanation: { contains: 0.45 },
  // A sentence's text, or its English translation.
  sentence: { exact: 1, contains: 0.4 },
  translation: { exact: 0.9, contains: 0.35 },
};

/**
 * Taken from a gloss's strength for each sense before the one that matched, and from a character meaning's for each
 * meaning before it, up to `maxPositionSteps`.
 */
export const positionStep = 0.06;
export const maxPositionSteps = 5;

/**
 * Cosine similarity maps to meaning linearly from a kind's `floor` (0) to its `ceiling` (1). Near a query, a word's or a
 * grammar point's nearest senses sit between about 0.7 and 0.9; sentences sit higher, 0.8 to 0.97, so the same
 * similarity means less.
 */
export const meaningScale: Record<ResultKind, { floor: number; ceiling: number }> = {
  word: { floor: 0.55, ceiling: 0.9 },
  character: { floor: 0.55, ceiling: 0.9 },
  grammar: { floor: 0.55, ceiling: 0.9 },
  sentence: { floor: 0.7, ceiling: 1 },
};

/**
 * A rating maps to 0 to 1 linearly from `ratingScale.rare` (0) to `ratingScale.common` (1). は rates 630, 食べる 1320,
 * 咀嚼 2100, and a word with no frequency or level 2400.
 */
export const ratingScale = { common: 400, rare: 2400 } as const;

/**
 * The shares of common: the rating; the word's easiest level, full at the first (`levels` of them, JLPT's five), or the
 * rating again for a node with no level, since JLPT's lists leave out particles such as ので; JMdict's common flag; and
 * the word's sentences on a log scale, full at `fullSentences`.
 */
export const commonShare = { rating: 0.6, level: 0.2, flag: 0.1, sentences: 0.1 } as const;
export const levels = 5;
export const fullSentences = 10000;

/**
 * Kinds in the order a tie lists them. A tie is rare: it takes the same route, how and commonness.
 */
export const kindOrder: ResultKind[] = ["word", "character", "grammar", "sentence"];

/**
 * Rows of a crowded kind in a list of every kind: the highest ranked, each at its own rank, and the rest behind
 * `?kind=`. Three of a page's 16 rows, so the first page keeps 13 for every other kind.
 */
export const crowdedRows: Record<CrowdedKind, number> = { name: 3 };

/** What a candidate brings to the ranking. */
export interface Features {
  text?: TextMatch;
  /** Cosine similarity to the query in the semantic index, when the node is among its nearest. */
  similarity?: number;
  /** The node's rating on the Elo scale; a character's is from its frequency rank (`characterRating` in `queries/levels.ts`). */
  rating?: number;
  common?: boolean;
  /** The rank of the word's easiest level, from 1: JLPT N5 is 1. */
  level?: number;
  /** Sentences in the word's list. */
  sentences?: number;
  dated?: boolean;
  /** For an exact match on a spelling several words count, the word's place among them, from 2: the first has none. */
  place?: number;
}

/** A node search found, by kind and its ID in the dataset, before it's ranked. */
export interface Candidate {
  kind: ResultKind;
  id: number;
  features: Features;
  /** The rating its row's level is cut from, when it isn't the one it ranks by: a stem verb's own, not its noun's. */
  ownRating?: number;
  /** A sentence's level, as the dataset cuts it (`sentence_rating.level`): its row's and its facet's. */
  level?: number;
  /** The crowded kind it's of, when it is of one: a name. */
  crowded?: CrowdedKind;
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** The text part, 0 to 1. */
export function textPart(text: TextMatch | undefined): number {
  if (!text) return 0;
  const strength = textStrength[text.route][text.how] ?? 0;
  return Math.max(0, strength - positionStep * Math.min(maxPositionSteps, text.position ?? 0));
}

/** The meaning part, 0 to 1. */
export function meaningPart(kind: ResultKind, similarity: number | undefined): number {
  if (similarity === undefined) return 0;
  const { floor, ceiling } = meaningScale[kind];
  return clamp((similarity - floor) / (ceiling - floor));
}

/** The common part, 0 to 1. */
export function commonPart(f: Features): number {
  const rating = f.rating === undefined ? 0 : clamp((ratingScale.rare - f.rating) / (ratingScale.rare - ratingScale.common));
  const sentences = f.sentences ? clamp(Math.log10(1 + f.sentences) / Math.log10(1 + fullSentences)) : 0;
  const level = f.level === undefined ? rating : clamp(1 - (f.level - 1) / levels);
  return commonShare.rating * rating + commonShare.level * level + (f.common ? commonShare.flag : 0) + commonShare.sentences * sentences;
}

/** Each part's share of the score, weighted, and their sum. */
export function score(kind: ResultKind, f: Features): ScoreParts {
  const text = weights.text * textPart(f.text);
  const meaning = weights.meaning * meaningPart(kind, f.similarity);
  const common = weights.common * commonPart(f);
  const dated = f.dated ? -weights.dated : 0;
  const round = (x: number) => Math.round(x * 1000) / 1000;
  return { score: round(text + meaning + common + dated), text: round(text), meaning: round(meaning), common: round(common), dated: round(dated) };
}

/**
 * Candidates in rank order, highest score first, each with its score. Ties go to a candidate of no crowded kind, so a
 * name lists after a word that matched as well and is as common, then by `kindOrder`, then, between words that share
 * the spelling matched, by `place`, then by ID.
 */
export function rank<C extends Candidate>(candidates: C[]): (C & { score: ScoreParts })[] {
  return candidates
    .map((c) => ({ ...c, score: score(c.kind, c.features) }))
    .sort(
      (a, b) =>
        b.score.score - a.score.score ||
        Number(a.crowded !== undefined) - Number(b.crowded !== undefined) ||
        kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) ||
        (a.features.place ?? 1) - (b.features.place ?? 1) ||
        a.id - b.id,
    );
}

/**
 * `ranked` as a list of every kind shows it: of each crowded kind, the first `crowdedRows`, where they rank, and how
 * many it left out. A list that is all of one crowded kind has nothing for it to crowd, and keeps every one.
 */
export function uncrowd<C extends Candidate>(ranked: C[]): { listed: C[]; more: { kind: CrowdedKind; count: number }[] } {
  const only = ranked[0]?.crowded;
  if (ranked.every((c) => c.crowded !== undefined && c.crowded === only)) return { listed: ranked, more: [] };
  const seen = new Map<CrowdedKind, number>();
  const listed = ranked.filter((c) => {
    if (c.crowded === undefined) return true;
    const nth = (seen.get(c.crowded) ?? 0) + 1;
    seen.set(c.crowded, nth);
    return nth <= crowdedRows[c.crowded];
  });
  const more = [...seen].flatMap(([kind, count]) => (count > crowdedRows[kind] ? [{ kind, count: count - crowdedRows[kind] }] : []));
  return { listed, more };
}

/** The same node found by more than one route, as one candidate: its strongest text match and every other feature. */
export function merge<C extends Candidate>(candidates: C[]): C[] {
  const byKey = new Map<string, C>();
  for (const c of candidates) {
    const key = `${c.kind}/${c.id}`;
    const seen = byKey.get(key);
    if (!seen) {
      byKey.set(key, { ...c, features: { ...c.features } });
      continue;
    }
    // Whatever else a route knew about the node, such as the sense search by meaning found, stays.
    for (const [k, v] of Object.entries(c)) if (k !== "features" && !(k in seen)) Object.assign(seen, { [k]: v });
    const f = seen.features;
    if (c.features.text && textPart(c.features.text) > textPart(f.text)) f.text = c.features.text;
    if (c.features.similarity !== undefined) f.similarity = Math.max(f.similarity ?? -1, c.features.similarity);
    f.rating ??= c.features.rating;
    f.level ??= c.features.level;
    f.common ||= c.features.common;
    f.sentences ??= c.features.sentences;
    f.dated ||= c.features.dated;
    f.place ??= c.features.place;
  }
  return [...byKey.values()];
}

// A node's list: everything one edge from a word, a kanji or a grammar point, of every kind, scored by
// one function and placed so no kind crowds the top (`rankWall` in `wall.ts`). Its weights are here beside search's.

/** The kinds of item a node's list holds: the parts of a word that have no page, the nodes around it, and its explanation. */
export type ListKind = "explanation" | "form" | "grammar" | "word" | "name" | "character" | "sentence";

/**
 * score = tie × `listWeights.tie` + ease × `listWeights.ease` + prior[kind] × `listWeights.prior`
 *
 * - tie, 0 to 1: how strongly the item belongs to this node rather than to the language at large (`listRelation`, and
 *   `formTie` and `sentenceTie` in `wall.ts`).
 * - ease, 0 to 1: (5 − level) / 4, so a level-1 item is 1 and a level-5 item 0; an item with no level takes its kind's
 *   `unratedEase`, 0 for most: a form no count covers is rare. The same level
 *   the row's dots show, on its kind's own scale. A reader's own level later takes its place: 1 − |level − the
 *   reader's| / 4.
 * - prior, 0 to 1: how much a reader wants the kind at all on this node's page, before anything about the item.
 */
export const listWeights = { tie: 0.45, ease: 0.35, prior: 0.2 } as const;

/** Ease for an item with no level, by kind: an explanation is written in the reader's language, for any reader. */
export const unratedEase: Partial<Record<ListKind, number>> = { explanation: 1 };

/**
 * Each kind's prior, on the page of each kind of node. A kind that page doesn't list has none. A name, which decision
 * 0017 didn't weigh, sits below every other kind: a word's homophones and a kanji's names are many and seldom wanted.
 */
export const listPrior: Record<"entry" | "character" | "grammar" | "sentence", Partial<Record<ListKind, number>>> = {
  entry: { grammar: 0.8, sentence: 0.7, character: 0.6, word: 0.5, form: 0.4, name: 0.3 },
  character: { word: 1, sentence: 0.7, grammar: 0.8, character: 0.4, name: 0.3 },
  grammar: { explanation: 1, word: 0.6, sentence: 0.8, grammar: 0.5, character: 0.4 },
  sentence: { sentence: 1, word: 0.8, grammar: 0.6, character: 0.3 },
};

/**
 * A word's, a character's or a grammar point's tie, by how it relates to the node: fixed, but for a sentence's own
 * parts, which tie by their rarity in it (`partTie` in `wall.ts`).
 */
export const listRelation = {
  /** A grammar point built on the word, or written with the character. */
  grammar: 0.8,
  /** A character of the word's headword. */
  headwordCharacter: 0.7,
  /** A character only another written form has: 喰 on 食べる. */
  formCharacter: 0.35,
  /** A character the grammar point's pattern is written with: 方 on 方がいい. */
  patternCharacter: 0.7,
  /** A grammar point whose explanation links the word or the grammar point: the link leads back. */
  mentionedIn: 0.5,
  /** A word written with the character. */
  characterWord: 0.7,
  /** A word whose form holds the word: 秘密を漏らす on 秘密. */
  builtFrom: 0.55,
  /** A character built on the character as a part. */
  partOf: 0.45,
  /** A character built on another shape of the character, and not on it: 繪 on 絵, built on 會, 会's old form. */
  variantPartOf: 0.3,
  /** A word the grammar point is built on: べし on べき. */
  grammarWord: 0.8,
  /** A word whose form spells the grammar point. */
  grammarUse: 0.6,
  /** A word or a name read as the word's headword is, in hiragana or katakana: 留美 and ルビー on るびー. */
  homophone: 0.4,
  /** A name glossed as the name is, in another spelling: ルービ on るびー, both "Ruby". */
  sameName: 0.6,
  /** A particle, auxiliary or copula in the sentence: it holds the sentence together and says little alone. */
  functionWord: 0.15,
  /** A word built from one of the sentence's words: 何か from 何. */
  builtFromPart: 0.6,
} as const;

/**
 * A sentence's own part ties at `partShare` × `partTie`, 0.3 to 0.5: below what's beyond the sentence, which a reader
 * of the page hasn't seen yet. The outline above the list already shows every part.
 */
export const partShare = 0.5;

/**
 * Placement: the list is built greedily, each place taken by the item whose score × `diversity` ^ n is highest, where n
 * counts the items of its kind already placed, and a sentence near one already placed loses more (`lookalike`). Across
 * kinds a fourth sentence competes at a third of its score, so the top of the list holds every kind that has a strong
 * item.
 */
export const diversity = 0.7;

/** How much a placed sentence's nearness takes from another's score: 0.6 × nearness, the nearest placed one's. */
export const lookalike = 0.6;

/**
 * How many of a kind's best remaining items placement weighs for each place. The decay is the same within a kind, so
 * only nearness lifts an item over a better one of its kind; an item outside the window waits until places above it
 * are taken. With 16 items a page, a window of 50 reaches past any page's own sentences.
 */
export const placementWindow = 50;

/**
 * How deep placement runs: fifteen pages of 16. Past it the list is in score order, so a deep page costs no more than
 * the 15th, and the look-alike catch-up compares at most 240 placed sentences.
 */
export const placementDepth = 240;

/**
 * The sentences placement weighs at most, the best by score: a word with tens of thousands, such as の, places its
 * best 500 and lists the rest after them in score order. A page deeper than that reads further down.
 */
export const placedSentences = 500;

/** How many items a page of the list holds: eight in each of a wide page's two columns when every row fits one. */
export const listPageSize = 16;
