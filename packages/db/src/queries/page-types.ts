import type { EntryLevel, EntrySentence, GrammarRating, SentenceGrammar, SentenceToken, SentenceWord } from "./entry-types.ts";
import type { CharacterHit, FrequencyRank, HeadwordParts, ListedNode, NodeList, Page, RelatedGrammarPoint, SearchHit, SearchList, Source } from "./result-types.ts";

export interface CharacterReading {
  /** BCP 47 tag of the language the reading belongs to. */
  language: string;
  /** The source's reading type: `on`, `kun`, `nanori`. */
  type: string;
  /** How `text` is written: `kana`, `pinyin`. */
  system: string;
  text: string;
  /**
   * How many of the character's words read it so, by the kana heuristic `?reading=` narrows by: an on or kun reading's,
   * 0 when none does.
   */
  words?: number;
  sourceId: string;
}

/** A meaning of a character as one language uses it, glossed in another. */
export interface CharacterMeaning {
  language: string;
  /** BCP 47 tag of `text`. */
  glossLanguage: string;
  text: string;
  sourceId: string;
}

/** A character's stroke count, or its level in a named scheme, in one language. */
export interface CharacterFact {
  language: string;
  /** `strokes`, or a level scheme: `grade`, `jlpt-pre2010`. */
  scheme: string;
  /** The stroke count, or the level's name in the scheme. */
  value: string;
  /** Order within a level scheme, from 1 for the first level a learner meets. */
  rank?: number;
  sourceId: string;
}

/** A lexeme with a written form that uses the character. */
export interface CharacterWord {
  sourceId: string;
  ref: string;
  language: string;
  /** The spelling the lexeme is shown by: its first written form, or its kana when it is usually written in kana. */
  headword: string;
  /** The lexeme's first written form that uses the character. */
  form: string;
  /** That form's first reading, when it differs from the form and the headword. */
  reading?: string;
  /** The first gloss of the leading sense, the one the word's page lists first. */
  gloss?: string;
  /** The leading sense's part-of-speech codes, in the source's order: what a row colours the word by. */
  pos?: string[];
  /** `form`'s parts, when the analyzer splits it into two or more: a row colours it by them. */
  parts?: HeadwordParts;
  /** The character the list is about, which its row marks in `form`. */
  mark?: string;
  /** Its Zipf value: log10 of occurrences per billion words. */
  zipf?: number;
  /** Its rating on the dataset's Elo scale, when it has one: the level its row shows. */
  rating?: number;
}

/** A character's frequency: its rank among kanji, how often it's written, and how much text the kanji up to it cover. */
export interface CharacterFrequency extends FrequencyRank {
  /** Occurrences per million kanji in text. */
  perMillion: number;
  /** The share of kanji in text the kanji ranked up to it make up, from 0 to 1. */
  coverage: number;
}

/** A group of a character's strokes: a part it's built from, where it sits, and the parts inside it. */
export interface StrokeGroup {
  element?: string;
  /** Where the group sits in its parent: `left`, `right`, `top`, `bottom`, `kamae`, `tare`, `nyo`. */
  position?: string;
  /** Which piece it is of a part split around another, from 1: 衡's 行 is pieces 1 and 2. */
  part?: number;
  /** The character a variant form writes: 水 for 氵. */
  original?: string;
  /** True when the group is the character's radical. */
  radical?: boolean;
  /** SVG path data on a 109 by 109 grid, in stroke order. */
  strokes: string[];
  parts: StrokeGroup[];
}

/**
 * A part of a character that has a page, with its first English meaning. A variant form no word uses, or with no meaning,
 * leads to the character it writes, and takes its meaning: 氵 leads to 水, "water".
 */
export interface CharacterPart {
  text: string;
  /** The character whose page the part links to, when it isn't `text`. */
  page?: string;
  meaning?: string;
  /** Its level's rating, from its place among kanji (`characterRating`), when it's listed as a tile and has one. */
  rating?: number;
}

/** A character's strokes as one source groups them, and the parts it's built from that have pages. */
export interface CharacterStrokes {
  sourceId: string;
  group: StrokeGroup;
  /** SVG paths in writing order, across all groups. */
  paths: string[];
  parts: CharacterPart[];
}

/** A kind of variant, as its source names it: Unihan's `kTraditionalVariant`, KANJIDIC2's `variant`. */
export interface VariantKind {
  sourceId: string;
  type: string;
}

/** Another form of a character, with every kind of variant its sources call it. */
export interface CharacterVariant {
  text: string;
  kinds: VariantKind[];
}

/** The characters built on one of a character's variants, when it's another shape of the same character. */
export interface VariantPartOf {
  /** The variant they're built on. */
  variant: string;
  kinds: VariantKind[];
  /** The first page of them, as the variant's own page lists them, less those the character is a part of itself. */
  characters: CharacterPart[];
  total: number;
}

/** One character: its data in each language and the words that use it. */
export interface Character {
  text: string;
  codepoint: number;
  /**
   * Its readings, in the source's order. With more than 20 in all, each type keeps its first 10, the readings most words
   * read first, and the reading the words are narrowed to. `?readings=all` answers them all.
   */
  readings: CharacterReading[];
  /** How many readings each type holds in all, by type. */
  readingTotals?: Record<string, number>;
  meanings: CharacterMeaning[];
  /** Stroke counts first, then levels by scheme. */
  facts: CharacterFact[];
  /** Everything one edge from it: the words and names written with it, the characters built on it and on its other shapes, its grammar points and its sentences. */
  list?: NodeList;
  words?: CharacterWord[];
  wordPage?: Page;
  reading?: string;
  /** Its frequency among kanji, when its words have frequencies. */
  frequency?: CharacterFrequency;
  /** Its strokes, grouped by the parts it's built from, when a source draws it. */
  strokes?: CharacterStrokes;
  partOf?: CharacterPart[];
  partOfPage?: Page;
  /**
   * Its other forms, each with the kinds its sources call it, read both ways: a row that names this character as another's
   * variant shows here by its inverse kind. Forms of the same character in another script first.
   */
  variants?: CharacterVariant[];
  variantPartOf?: VariantPartOf[];
  /** The grammar points whose pattern is written with it (`grammar_point_character`), the point with the most matched sentences first, each with its rating. */
  grammar?: (RelatedGrammarPoint & { rating?: number })[];
  sentences?: EntrySentence[];
  sentencePage?: Page;
  /** The sources of the character's data first, then those of all its words and their order, its variants, the characters it's a part of, its sentences and its grammar links. */
  sources: Source[];
}

/** A grammar point in a list of them. */
export interface GrammarListItem {
  slug: string;
  /** Its pattern: `～てから`. */
  pattern: string;
  /** The first sentence of its first explanation, when it has one. */
  summary?: string;
  /** How hard it is, on the scale sentences are rated on, when it has a level to rate it by. */
  rating?: number;
  /** How many sentences use it: the length of its page's list. */
  sentences: number;
}

/** Every grammar point of one language, easiest first. */
export interface GrammarIndex {
  /** BCP 47 tag of the patterns' language. */
  language: string;
  /** Easiest first, by rating; a point with no rating last. */
  points: GrammarListItem[];
  /** The sources of the points, their source points and the lines the list shows. */
  sources: Source[];
}

/** A source's own point that a grammar point is made of, which the footer credits. */
export interface GrammarSourcePoint {
  sourceId: string;
  ref: string;
  /** The pattern as the source writes it, or the heading it files it under. */
  pattern: string;
  /** Its levels at its source, easiest first: `N4`. */
  levels: EntryLevel[];
}

/**
 * The nodes an explanation in Jargon's markup names, resolved for drawing: each by its address (`word:jmdict/1171900`,
 * `sentence:tatoeba/189671`, `char:雨`, `grammar:grammar-tags/ga`) as its kind's row takes it, and each sentence set with
 * a mark, by `<sentence> <mark>`, to the positions of the tokens it marks. A body that names a node missing here draws
 * nothing.
 */
export interface ExplanationNodes {
  nodes: Record<string, ListedNode>;
  marks: Record<string, number[]>;
  /**
   * Each sentence that shows an outline, by its address: one an `outline=` tags, or one set as a block that marks a
   * word or grammar point. Its tokens as its page sends them, with each inflection, and all its words and grammar
   * points: the outline starts at the marked tokens and follows a selection in the sentence.
   */
  outlines?: Record<string, { tokens: SentenceToken[]; words: SentenceWord[]; grammar: SentenceGrammar[] }>;
}

/** What a grammar point means and how it's used, from one source. */
export interface GrammarExplanation {
  sourceId: string;
  ref: string;
  /** The heading the source files it under. */
  heading: string;
  /** BCP 47 tag of `text`. */
  language: string;
  /** Paragraphs separated by a blank line. A paragraph's lines break where the source breaks them. */
  text: string;
  /** `jargon`: a model's explanation in Jargon's markup (`ExplanationBody`). Absent: paragraphs as above. */
  format?: "jargon";
  /** The nodes a markup explanation names, as the page draws them. */
  nodes?: ExplanationNodes;
}

/** One grammar point: Jargon's own, made of its sources' points for one pattern, its explanation and the sentences that use it. */
export interface GrammarPoint {
  slug: string;
  language: string;
  pattern: string;
  /** The point's title and its meaning in one sentence, as a list's row shows it. */
  title?: string;
  summary?: string;
  /** How hard it is, on the scale sentences are rated on: from the easiest level of its source points. */
  rating?: number;
  /** Its level and its place among its language's rated grammar points, when it has a rating. */
  difficulty?: GrammarRating;
  /** The sources' points it's made of, which the footer credits with their levels. Their explanations aren't sent. */
  members: GrammarSourcePoint[];
  /** The explanations a model or a rule wrote. A source's explanation shows nowhere. */
  explanations: GrammarExplanation[];
  /** The words the point is built on (`grammar_point_word`), in its list's order, each with its rating. */
  words?: (SearchHit & { rating?: number })[];
  characters?: CharacterHit[];
  /** Everything one edge from it: its explanations, the words it's built on and those that spell it, the characters its pattern is written with, the grammar points whose explanations link it, and its sentences. */
  list?: NodeList;
  sentences?: EntrySentence[];
  sentencePage?: Page;
  mentionedIn?: (RelatedGrammarPoint & { rating?: number })[];
  /**
   * One page of what uses the point: its sentences and the words whose written forms spell it, as one list,
   * easiest first, `?page=` from 1. `sentences` holds this page's sentences; `sentencePage` counts every sentence in its
   * `total`, and its `page` and `size` are this list's.
   */
  uses?: ListedNode[];
  usePage?: Page;
  /** The point's source first, then the sources of its source points and summary, and of what the list's page shows: its explanations, words, characters, linking points, sentences and their matchers. */
  sources: Source[];
}

/** A character a homepage lists, linked to its page. */
export interface HomeCharacter {
  text: string;
  /** BCP 47 tag of the language its first meaning describes. */
  language: string;
  /** Its first meaning, when it has one. */
  meaning?: string;
  /** Its level's rating, from its place among kanji (`characterRating`), when it has one. */
  rating?: number;
}

/** What the homepage shows: a sample of the dataset and facts it tells. */
export interface Home {
  /** The most frequent lexemes, by Zipf value. */
  words: SearchHit[];
  /** The characters at the first level of the first character level scheme: KANJIDIC2's school year 1. */
  characters: HomeCharacter[];
  /** The scheme and level `characters` hold. */
  characterLevel?: { scheme: string; level: string };
  /** The share of kanji in text the most common `rank` kanji make up, at a few ranks. */
  coverage?: { rank: number; share: number }[];
  /** The share of written characters each script makes up, weighted by word frequency. */
  scripts?: { script: string; share: number }[];
  /** The kanji in the most words written once per million words or more often. */
  productive?: { text: string; words: number; rating?: number }[];
  /** How many kanji the frequencies rank. */
  kanjiCount?: number;
  /** A character drawn for this visit, with its first page of words. */
  spotlight?: Character;
  /** Themes drawn for this visit: each a query and the first page of what search finds for it. */
  themes?: { title: string; search: SearchList }[];
  /** The sources of the words, their frequencies and the characters. */
  sources: Source[];
}
