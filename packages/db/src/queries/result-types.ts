// The JSON the server answers under /api/. The server builds it from the dataset; the pages render it.
import type { EntryForm, EntrySentence, SentenceGrammarUse, SentenceToken, SentenceWordUse, UsageLabels } from "./entry-types.ts";
import type { Level } from "./levels.ts";
import type { GrammarExplanation } from "./page-types.ts";

/** What made a source's rows: a source that states them, a rule in Jargon's code that derives them, or a model. */
export type SourceKind = "source" | "rule" | "model";

/** An exchange with a model, as sent and received. */
export interface ProducerExample {
  messages: { role: string; content: string }[];
  /** An ISO 8601 date or time. */
  capturedAt: string;
  /** The page of a record it made. */
  subject?: { kind: string; source: string; ref: string } | null;
}

/** How a rule or a model made its rows. */
export interface Producer {
  /** What was done, whatever did it: `word-senses`. */
  task: string;
  /** The language of the text it writes for a reader. */
  readerLanguage?: string;
  /** The model's ID where it's published or served. None for a rule. */
  model?: string;
  /** The model's short name, as a page's footer shows it. */
  modelName?: string;
  modelVersion?: string;
  /** The service that served the model. */
  provider?: string;
  /** The program that ran the model. */
  harness?: string;
  /** The code or prompt that made the rows: a path in Jargon's repo. */
  method: string;
  methodVersion: string;
  /** When the model ran, as an ISO 8601 date or time. None for a rule, which runs in every build. */
  ranAt?: string;
  /** What each row was made from. */
  given: string;
  /** A language model's prompt as sent, each input a row fills in written `{{table.column}}`. */
  prompt?: string;
  /** The request's parameters as sent, but the prompt and the inputs. */
  parameters?: Record<string, unknown>;
  /** The JSON Schema the model's answer was held to. */
  outputSchema?: Record<string, unknown>;
  examples?: ProducerExample[];
}

/** A dataset source, with what its license asks a screen to show. */
export interface Source {
  id: string;
  name: string;
  version: string;
  url: string;
  license: string;
  licenseUrl: string;
  attribution: string;
  /** What made the source's rows. */
  kind: SourceKind;
  /** The studied language its rows describe. None for several. */
  language?: string;
  /** The corpus its rows belong to, as the source that holds it. A corpus names itself. */
  corpus?: { id: string; name: string };
  /** How a rule or a model made the rows. */
  producer?: Producer;
}

/** A source with the rows it made per table and, when it holds sentences, how many in each language, the most first. */
export interface SourceDetail extends Source {
  rows: { table: string; rows: number }[];
  sentences?: { language: string; count: number }[];
}

/** Every source in the dataset, in ID order: the sources page. */
export interface SourceList {
  sources: SourceDetail[];
}

/** Every model in the dataset, in ID order, each with how it ran: the models page. */
export interface ModelList {
  models: SourceDetail[];
}

/** A source's tag code with its description. */
export interface Tag {
  code: string;
  description: string;
}

/** Which page of a longer list a response holds. Pages count from 1. */
export interface Page {
  page: number;
  /** Rows on a full page. */
  size: number;
  /** Rows in the whole list. */
  total: number;
}

/** The number of the last page, 1 for an empty list. */
export function lastPage(page: Page): number {
  return Math.max(1, Math.ceil(page.total / Math.max(1, page.size)));
}

export interface SearchHit {
  sourceId: string;
  ref: string;
  /** BCP 47 tag of the lexeme's language. */
  language: string;
  /** The spelling the lexeme is shown by: its first written form, or its kana when it is usually written in kana. */
  headword: string;
  /** The headword's first reading, when it differs from the headword. */
  reading?: string;
  /** The first gloss of the leading sense, the one the word's page lists first. */
  gloss?: string;
  /** The leading sense's part-of-speech codes, in the source's order: what a row colours the word by. */
  pos?: string[];
  /**
   * The headword's parts, when the analyzer splits it into two or more: a row colours it by them, as its page does. In
   * a list on a word's or a grammar point's page, the tokens that are that node are `marked`.
   */
  parts?: HeadwordParts;
  /** Its Zipf value: log10 of occurrences per billion words. */
  zipf?: number;
  /** The labels every sense of the word has (`UsageLabels`). */
  labels?: UsageLabels;
}

/**
 * A word's spelling as the analyzer splits it, with where its words and grammar points are and what colours them: all
 * a row needs to set the spelling part by part, in the colours its page sets it in. A list of sentences
 * carries its sentences' the same way.
 */
export interface HeadwordParts {
  tokens: SentenceToken[];
  words: SentenceWordUse[];
  grammar: SentenceGrammarUse[];
}

/** Where a word or character sits among all of its kind by how often it's written: 1 is the most common. */
export interface FrequencyRank {
  /** A word's Zipf value, or a character's log10 occurrences per million kanji. None for a kanji no word is written with. */
  value?: number;
  rank: number;
  total: number;
  /** How often it's written: occurrences per million words, or per million kanji for a kanji. */
  perMillion?: number;
  /** The share of its kind strictly less common than it, from 0 to 1: ties count on neither side. */
  moreCommonThan?: number;
  /** The share of running text its kind accounts for at each hundredth of their ranks, from the most common down. */
  distribution?: Distribution;
  /** What its place was derived from, when no count of its own covers it (`queries/levels.ts`). */
  derived?: LevelBasis;
}

/**
 * What a word's or a kanji's place was derived from when no count of its own covers it. A word can use a
 * sentence-based estimate, its listed level, or the rating floor. A kanji can use its words, the most common
 * first, or have no words written with it.
 */
export type LevelBasis =
  | { from: "sentences" }
  | { from: "level" }
  | { from: "none" }
  | { from: "words"; words: { text: string; zipf: number }[]; total: number }
  | { from: "unwritten" };

/**
 * How much of a population sits at each place among its ranks: the curve a distribution block draws. The block runs
 * from the common, or easy, end, and the item's `rank` of `total` places it.
 */
export interface Distribution {
  /**
   * The curve's height at each hundredth of the ranks, in the order the block runs, left to right, 100 values. For
   * words, the share of every ranked word's occurrences that the words in that hundredth account for, from the most
   * common down, and for kanji the same share of written kanji: each sums to 1. For sentences, from the easiest up, the
   * share of rated sentences whose rating is within a fortieth of the ratings' spread of the rating at that hundredth's
   * middle: how many sentences are about that hard.
   */
  density: number[];
  /**
   * Where levels 2 to 5 (`queries/levels.ts`) start along the axis, from 0 to 1: the share of the population at a
   * commoner, or easier, level than each. The block marks them on the curve, so the marker sits inside its level's
   * stretch. A word's level is its Zipf value's, a kanji's its rank's, a sentence's its rating's.
   */
  levels?: [number, number, number, number];
}

/** A character as a search lists it. */
export interface CharacterHit {
  text: string;
  /** BCP 47 tag of the language the readings and meanings describe, when there are any. Data in other languages is on the character's page. */
  language?: string;
  /** On readings, then kun readings, in the source's order. */
  readings: string[];
  meanings: string[];
}

/** The kinds of node a search lists. */
export type ResultKind = "word" | "character" | "grammar" | "sentence";

/**
 * The kinds of result one query can match by the hundreds, as the kanji of a surname begin hundreds of names. A search
 * lists the first few of such a kind among the rest (`crowdedRows` in `queries/ranking.ts`); its kind facet counts them
 * all, and the same search with `?kind=` lists that kind alone, every one. A name is a word whose lexeme is of kind
 * `name`: its result is of kind `word`, and its page the entry page.
 */
export const crowdedKinds = ["name"] as const;
export type CrowdedKind = (typeof crowdedKinds)[number];

/** How a query matched a node's own text. */
export interface TextMatch {
  /**
   * What it matched: a word's `spelling`, `reading`, its reading in `romaji` or a `gloss`; a `character` itself, its
   * English `meaning` or its `character-reading`; a grammar point's `pattern` or its `explanation`; a `sentence`'s text
   * or its `translation`.
   */
  route:
    | "spelling"
    | "reading"
    | "romaji"
    | "gloss"
    | "character"
    | "meaning"
    | "character-reading"
    | "pattern"
    | "explanation"
    | "sentence"
    | "translation";
  /** The whole text, its start, a phrase in it, or, for a character, one of the query's kanji. */
  how: "exact" | "prefix" | "contains" | "part";
  /** The text that matched, when it isn't the one a row shows first: a later gloss, a meaning, a translation. */
  text?: string;
  /** For a gloss, the position of its sense; for a character's meaning, the meaning's; from 0. */
  position?: number;
}

/** What each part of the ranking added to a result's score, weighted (`queries/ranking.ts`), and the sum. */
export interface ScoreParts {
  score: number;
  text: number;
  meaning: number;
  common: number;
  /** Negative for an archaic, obsolete or rare word, one matched by a rare or outdated spelling, or a rare character. */
  dated: number;
}

/** Why a result is in the list. */
export interface ResultMatch {
  text?: TextMatch;
  /** Found by meaning in the semantic index: the cosine similarity, and for a word the glosses of the nearest sense. */
  meaning?: { similarity: number; sense?: string };
  score: ScoreParts;
}

/** A node of any kind a stacked list shows, as one row each (`NodeRow` in `components/jargon/rows.tsx`). */
export type ListedNode = (
  | { kind: "word"; word: SearchHit }
  | { kind: "character"; character: CharacterHit }
  | { kind: "grammar"; grammar: RelatedGrammarPoint }
  | { kind: "sentence"; sentence: EntrySentence }
) & {
  /**
   * Its rating on the dataset's Elo scale, which the row's level is cut from (`ratingLevel` in `queries/levels.ts`): a
   * word's, a grammar point's or a sentence's from the dataset; a character's from its frequency rank among kanji
   * (`characterRating`). None for a node with none.
   */
  rating?: number;
};

/** A kind of item a node's list holds: a part of a word with no page, a node around it, its explanation. */
export type NodeListKind = "explanation" | "form" | "grammar" | "word" | "name" | "character" | "sentence";

/** How an item ties to the node whose list holds it: the reason it's listed, which the page doesn't caption. */
export type NodeListRelation =
  | "form"
  | "grammar"
  | "headwordCharacter"
  | "formCharacter"
  | "builtFrom"
  | "homophone"
  | "sameName"
  | "characterWord"
  | "partOf"
  | "variantPartOf"
  | "patternCharacter"
  | "mentionedIn"
  | "grammarWord"
  | "grammarUse"
  | "explanation"
  | "sentence"
  | "part"
  | "builtFromPart"
  | "similar";

/**
 * One item of a node's list: a node one edge from it, drawn as its kind's row (a name as a word's), a written form of
 * the word, or one of a grammar point's explanations, which the page draws from `GrammarPoint.explanations`.
 */
export type NodeListItem = (
  | { kind: "word" | "name"; word: SearchHit }
  | { kind: "character"; character: CharacterHit }
  | { kind: "grammar"; grammar: RelatedGrammarPoint }
  | { kind: "sentence"; sentence: EntrySentence }
  | { kind: "form"; form: EntryForm }
  | { kind: "explanation"; explanation: Pick<GrammarExplanation, "sourceId" | "ref" | "heading"> }
) & {
  /** Its rating on its kind's Elo scale, as `ListedNode.rating`; none for a form. */
  rating?: number;
  /** Its level, 1 to 5, as its row's dots show it: a form's from its Zipf value. */
  level?: number;
  /** Its score, 0 to 1: 0.45 × tie + 0.35 × ease + 0.20 × its kind's prior (`listWeights` in `queries/ranking.ts`). */
  score: number;
  relation: NodeListRelation;
  /** The node's readings it names, which the reading facet counts it under; none when it's true of every reading. */
  readings?: string[];
};

/** What narrows and orders a node's list: `?kind=`, `?level=`, `?reading=` and `?order=`, which takes one kind. */
export interface NodeListFilter {
  kind?: NodeListKind;
  /** The selected levels in ascending order, passed in the URL as a comma-separated list. */
  level?: readonly Level[];
  reading?: string;
  /** `ranked`, the default; `easy`, easiest first; `source`, the order of the item's own list. */
  order?: "ranked" | "easy" | "source";
}

/** One facet: each value with how many items it leaves with the other facets as set, and how many it leaves cleared. */
export interface NodeListFacet<V> {
  all: number;
  /** In the facet's order. A value that would leave nothing isn't listed. */
  values: { value: V; count: number }[];
}

export interface NodeListFacets {
  kind: NodeListFacet<NodeListKind>;
  level: NodeListFacet<Level>;
  /** The node's readings that name an item: a word's and a character's. */
  reading: NodeListFacet<string>;
}

/**
 * Everything one edge from a word, a character or a grammar point, as one list: every item scored, the
 * list placed so no kind crowds its top and look-alike sentences thin out, narrowed by the filter. One page of it.
 */
export interface NodeList {
  items: NodeListItem[];
  /** `?page=` from 1, `size` items to a page (16), and `total` items the filter leaves. */
  page: Page;
  filter: NodeListFilter;
  facets: NodeListFacets;
}

/** One row of a search: a node of any kind, and why it matched. */
export type SearchResult = ListedNode & { match: ResultMatch };

/**
 * One ranked list of what a query matches, of every kind, by its text and by its meaning, narrowed and counted by the
 * facets a node's list takes (`NodeListFilter`), but its order: by kind, a name its own; by level; and by reading.
 */
export interface SearchResponse {
  query: string;
  /** One page of the results, highest score first. */
  results: SearchResult[];
  /** `?page=` from 1, `size` results to a page (16), and `total` results the filter leaves. */
  page: Page;
  /** What `?kind=`, `?level=` and `?reading=` narrowed the list to, made whole. */
  filter: NodeListFilter;
  /**
   * Each facet's values with how many results each would list, the other facets as set. The reading facet offers a
   * one-kanji query's readings, and no other query has one.
   */
  facets: NodeListFacets;
  /** The sources of the results, or every source when there are none. */
  sources: Source[];
}

/** A search's results without its facets: what a homepage's theme shows of one. */
export type SearchList = Omit<SearchResponse, "filter" | "facets">;

/** A lexeme found by meaning: one of its senses is near the query in the semantic index. */
export interface RelatedHit extends SearchHit {
  /** The glosses of the sense that matched, joined with "; ". */
  sense: string;
}

/** A grammar point as a list shows it: found by meaning, or a search result. */
export interface RelatedGrammarPoint {
  /** Its key and its URL's last segment: `てくれる`. */
  slug: string;
  /** BCP 47 tag of the pattern's language. */
  language: string;
  /** Its pattern: `～てから`. */
  pattern: string;
  /** The first sentence of its first explanation, when it has one. */
  summary?: string;
}

/** The lexemes, grammar points and example sentences nearest a query by meaning, each kind nearest first. */
export interface RelatedResponse {
  query: string;
  /** False when the dataset has no semantic index or the query couldn't be embedded: every list is then empty. */
  available: boolean;
  hits: RelatedHit[];
  grammar: RelatedGrammarPoint[];
  /** Each token links to its entry, where the app lists the sentence. */
  sentences: EntrySentence[];
  /** The sources of the hits, the grammar points, the sentences and their translations, and the vectors' model. */
  sources: Source[];
}
