import type { Distribution, FrequencyRank, NodeList, Page, RelatedGrammarPoint, SearchHit, Source, Tag } from "./result-types.ts";

export interface EntryForm {
  text: string;
  /** ISO 15924 script code. */
  script: string;
  tags: Tag[];
  /** The characters in `text` that have a page, in order of first use. */
  characters: string[];
  /**
   * Its own Zipf: the word's share of wordfreq's count of this spelling or, for a spelling the word didn't count (a form
   * marked rare, outdated or search-only, a kana reading of a kanji form, or a spelling wordfreq doesn't list), its
   * share of the word's uses in the sentences applied to the word's Zipf. None when the word didn't count it and no
   * sentence uses it.
   */
  zipf?: number;
  /**
   * The reading its row needs: the one a kana form spells, with the tags JMdict puts on that reading, or the first that
   * reads any other form, whose kana its furigana show. `readings` leaves out a reading the furigana show.
   */
  reading?: { text: string; tags: Tag[] };
}

export interface EntryReading {
  text: string;
  /** How `text` is written: `kana`, `pinyin`. */
  system: string;
  tags: Tag[];
  /** The written forms the reading belongs to, in the source's order. */
  forms: string[];
  /** True when the reading belongs to only some of the forms it could. */
  restricted: boolean;
}

export interface EntryGloss {
  text: string;
  /** BCP 47 tag of the gloss. */
  language: string;
  /** The source's gloss type: `literal`, `figurative`, `explanation`, `trademark`. */
  type?: string;
}

/**
 * A tag on a sense, with its kind: `pos` (part of speech), `field` (subject field: go, medicine), `dialect`, or
 * `usage` (register and usage notes: colloquial, honorific, usually written in kana). On another dictionary's sense,
 * Wiktionary's, `label`: its labels as wiktextract splits them, `slang`, `Internet`, `Kansai`, `transitive`.
 */
export interface EntrySenseTag extends Tag {
  kind: string;
  /** What it says of the sense's variety, register, currency or attitude is in the sense's `labels`, which show in its place. */
  labelled?: true;
}

export interface EntrySense {
  /**
   * Its number in the source's order, from 1. An entry lists its senses by their score (`senseScore`), so the number
   * can differ from its place.
   */
  number?: number;
  partsOfSpeech: Tag[];
  /** Its tags of every kind but `pos`, in the source's order. */
  tags: EntrySenseTag[];
  glosses: EntryGloss[];
  /** The written forms the sense is restricted to. Empty means every form. */
  forms: string[];
  /** The readings the sense is restricted to. Empty means every reading. */
  readings: string[];
  /**
   * How often it's the sense used: the word's listed sentences whose chosen sense it is (`sentence_sense`), and their
   * share of those with any sense chosen. A word of one sense has it in every sentence. None when no sentence has it.
   */
  usage?: SenseUsage;
  labels?: UsageLabels;
}

/**
 * Where, how and when a sense is used, and what its speaker thinks of the thing, as its tags say (`tag_usage`), each
 * in the order of its scale. A sense with none has no labels: no variety is the default, and none means neutral,
 * current, and no attitude stated. A word's labels are those every one of its senses has.
 */
export interface UsageLabels {
  varieties?: VarietyLabel[];
  /** From the plain to the marked: `formal`, `informal`, `slang`, `vulgar`. */
  register?: string[];
  /** From the new to the gone: `new`, `dated`, `archaic`, `obsolete`. */
  currency?: string[];
  /** `derogatory`, `offensive`, `humorous`, `euphemistic`. */
  attitude?: string[];
}

/** A variety of the word's language: a place it's used in, or a group that uses it. */
export interface VarietyLabel {
  /** Its code within the language: `kansai`, `internet`. */
  code: string;
  /** Its name in the reader's language: "Kansai". */
  name: string;
  kind: "place" | "group";
}

export interface SenseUsage {
  sentences: number;
  /** From 0 to 1. */
  share: number;
}

/** A lexeme's level in a named scheme, such as `jlpt`, from one source. */
export interface EntryLevel {
  scheme: string;
  level: string;
  /** Order within the scheme, from 1 for the first level a learner meets. */
  rank: number;
  sourceId: string;
}

/** A lexeme's frequency in a named scheme, from one source. */
export interface EntryFrequency {
  /** `zipf`: log10 of occurrences per billion words. `common`: 1 when the source marks the word common. */
  scheme: string;
  value: number;
  sourceId: string;
  /** The written form the value came from, or the one that counted most. */
  form?: string;
}

/** A sentence with its own attribution: sources such as Tatoeba license each sentence separately. */
export interface Sentence {
  sourceId: string;
  ref: string;
  /** BCP 47 tag of the sentence's language. */
  language: string;
  text: string;
  /** The contributor's username at the source, when it names one. */
  author?: string;
  /** SPDX identifier of the sentence's license. */
  license: string;
  /** For a translation a model made, of a sentence no person translated, the model's name: the page marks it with an icon. */
  machine?: string;
}

/** A recording that speaks a sentence, recorded by a person or generated by a model: a page plays either the same way. */
export interface SentenceSpeech {
  /** Where the file is: the media bucket's URL for generated speech, or the source's URL. */
  url: string;
  /** Its MIME type: `audio/mpeg`. */
  mime: string;
  durationMs?: number;
  /** Its loudness from start to end, a slice's loudest sample each, as a whole percent of full scale: the player draws them as its waveform. */
  peaks?: number[];
  /** The source of the recording: the footer credits it. */
  sourceId: string;
  /** The media record's ID in the dataset. */
  mediaId: number;
  /** The page that credits it. */
  page: string;
  /** Who recorded it, and its title, when its source names them. */
  author?: string;
  /** The author's page, when the source links one. */
  authorUrl?: string;
  title?: string;
  /** What Jargon did to it, for the credit: `cut` for a clip cut to its line. */
  changed?: string;
  /** SPDX identifier of the recording's own license, and its deed: a model's recording of a share-alike sentence takes the sentence's. */
  license: string;
  licenseUrl: string;
  /** For a recording a model spoke, the model's name: the page marks it with the icon a model's translation carries. */
  machine?: string;
  /** For a recording a model spoke, the voice it spoke in, by the name its source ran it with: the page names it. */
  voice?: string;
}

/**
 * A picture a sentence describes: the same media record as a recording, with the picture's size. The
 * page shows it in the sentence's well, and the footer credits it.
 */
export interface SentencePicture extends Omit<SentenceSpeech, "durationMs" | "peaks" | "machine" | "voice"> {
  width?: number;
  height?: number;
}

/** One token of a sentence. */
export interface SentenceToken {
  text: string;
  /** How the analyzer read it, when its text has a kanji: furigana over it. */
  reading?: string;
  /** Its part of speech in this sentence, as the analyzer tags it: UniDic's `連体詞` for この. What colours it. */
  pos?: string;
  /** The entry the token links to, when it matched one. */
  entry?: { sourceId: string; ref: string };
  /** True when the token is part of the entry the page shows. */
  marked?: boolean;
  /**
   * How the token inflects the word it links to, when its text isn't the word's dictionary form: に is だ's
   * continuative form, なっ is なる before た. `form` names the form in plain English; `before` is the next token's
   * text when the token is a stem for it. Only a sentence's own page sends it.
   */
  inflection?: { word: string; form: string; before?: string };
}

export interface EntrySentence extends Sentence {
  tokens: SentenceToken[];
  translations: Sentence[];
  /** The recordings that speak it, a person's before a model's. None when nothing speaks it. */
  speech?: SentenceSpeech[];
  /** Its rating, when it has one: how hard it is, by its words and grammar. */
  rating?: number;
  /** Its level, 1 to 5, when it has a rating: cut from it at its language's cuts, which the dataset holds (`sentence_level`). */
  level?: number;
  /** Where, how and when the whole sentence is used, as the tags its source put on it say (`sentence_tag`), a sense's way. */
  labels?: UsageLabels;
  /** Where its words and grammar points are, to set it in their colours. */
  words?: SentenceWordUse[];
  grammar?: SentenceGrammarUse[];
}

/** Where a sentence uses a word, and what colours it there: all a list of sentences needs of the word. */
export interface SentenceWordUse {
  /** The parts of speech of the sense it has here, or its leading sense's when none was chosen, as its source codes them: JMdict's `prt` for a particle. */
  pos: string[];
  /** How hard the word is, on the scale sentences are rated on. */
  rating: number;
  /** The positions of the tokens that spell it, in order, each use of it included. */
  positions: number[];
  /** Each use of it: the first token's position and how many tokens spell it, more than one for a span. */
  runs: { position: number; length: number }[];
}

/** A word a sentence uses: the lexeme its tokens or a span of them link to. */
export interface SentenceWord extends SentenceWordUse {
  sourceId: string;
  ref: string;
  headword: string;
  /** The headword's first reading, when it differs from the headword. */
  reading?: string;
  /**
   * The first gloss of the sense it has in this sentence: its one sense's, or the chosen sense's. Absent when it has
   * more than one sense and none was chosen: then `glosses` lists them.
   */
  gloss?: string;
  /** How many senses the word has. */
  senses?: number;
  /** The sense chosen for it here, of more than one: its index in the entry's senses, from 0, and what chose it. */
  sense?: { index: number; by: "rule" | "model" };
  /** When it has more than one sense and none was chosen: the first gloss of each, in order. */
  glosses?: string[];
}

/** Where a sentence spells a grammar point: all a list of sentences needs of the point. */
export interface SentenceGrammarUse {
  /** The positions of the tokens that spell the pattern, in order: しか～ない is しか and ない, apart. */
  positions: number[];
}

/** A grammar point a matcher found in a sentence. */
export interface SentenceGrammar extends SentenceGrammarUse {
  slug: string;
  pattern: string;
  /** The first sentence of its first explanation, when it has one. */
  summary?: string;
  /** How hard the point is, on the scale sentences are rated on, when it has a level to rate it by. */
  rating?: number;
}

/** How hard a sentence is, among the rated sentences of its language. */
export interface SentenceRating {
  /** The rating at which a learner knows every word and grammar point in it with an even chance. */
  value: number;
  /** Its level, cut from its rating at its language's cuts, which the dataset holds (`sentence_level`). */
  level: 1 | 2 | 3 | 4 | 5;
  /** Its place among its language's rated sentences, 1 the easiest. Sentences of one rating share a place. */
  rank: number;
  total: number;
  /** The share of those sentences that rate lower: 0 to 1. */
  harderThan: number;
  /** How many of those sentences are about as hard as the one at each hundredth of their ranks, from the easiest up. */
  distribution?: Distribution;
}

/**
 * How hard a grammar point is, among the rated grammar points of its language: a sentence's rating's shape, with the
 * point's level on the difficulty scale, cut from its rating as a word's is (`ratingLevel` in `queries/levels.ts`).
 */
export interface GrammarRating extends SentenceRating {
  level: 1 | 2 | 3 | 4 | 5;
  /** How many of those points have its rating, it among them: they share its `rank`. Points rate by level, so many do. */
  tied: number;
}

/** One sentence and what it's made of: its tokens and their readings, words, grammar and characters. */
export interface SentenceDetail extends EntrySentence {
  /**
   * How many translations the sentence has. `translations` holds them all up to 20, and the first 10 of more, the best
   * first: `?translations=all` answers them all.
   */
  translationTotal?: number;
  /** The pictures it describes (role `caption`) whose file is served, in the order of their IDs. */
  pictures?: SentencePicture[];
  words: SentenceWord[];
  grammar: SentenceGrammar[];
  /** Its kanji that have pages, in order, each once: what each means and its readings, for furigana per character. */
  characters: EntryCharacter[];
  /** Its rating among the language's sentences, when it has one. */
  difficulty?: SentenceRating;
  /**
   * Everything around it as one list, one page of it: the sentences like it, the words built from its
   * words, and its own words, grammar points and kanji after them all. An explanation's outline reads none.
   */
  list?: NodeList;
  similar?: SimilarSentence[];
  /**
   * The sentence's source first, then the sources of its words, grammar, matchers and translations, and of what its
   * list's page shows.
   */
  sources: Source[];
}

/**
 * A sentence like another, with the tokens of the grammar points they share marked, and why it's listed: those points,
 * rarest first, and its score, from 0 to 1, with both halves. `meaning` is absent when the dataset has no semantic index.
 */
export interface SimilarSentence {
  sentence: EntrySentence;
  shared: { slug: string; pattern: string }[];
  score: number;
  grammar: number;
  meaning?: number;
}

export interface Entry {
  sourceId: string;
  ref: string;
  language: string;
  /** The spelling the lexeme is shown by: its first written form, or its kana when it is usually written in kana. */
  headword: string;
  /** The headword's first reading, when it differs from the headword. */
  reading?: string;
  /**
   * The written forms its page lists (`listedForms` in `queries/bounds.ts`), by level (`formLevel`), fewest dots first, ties
   * in the source's order, and those with a tag's note or no value last, in the source's order. More than 20 are cut to
   * the first 10, and `?forms=all` answers them all.
   */
  forms: EntryForm[];
  /** How many forms the whole list holds. */
  formTotal?: number;
  /**
   * The readings its page lists (`listedReadings`), in the source's order: those no listed form's furigana show, and
   * any with tags or a restriction. More than 20 are cut to the first 10, and `?readings=all` answers them all.
   */
  readings: EntryReading[];
  /** How many readings the whole list holds. */
  readingTotal?: number;
  /**
   * Its senses, beside its list and not in it, by their score (`senseScore` in `queries/wall.ts`): their share
   * of its sentences with a sense chosen, their place in the source's order and the level of that share. Each keeps its number in the source's
   * order. The first is the leading sense. More than 20 are cut to the first 10, and `?senses=all` answers them all.
   */
  senses?: EntrySense[];
  /** How many senses it has. */
  senseTotal?: number;
  /**
   * Its forms, grammar points built on it and those whose explanations link it, characters, words built from it,
   * homophones and sentences. A form carries its `reading`.
   */
  list?: NodeList;
  /** The leading sense's glosses, its first sense: the word's main meaning. */
  leadGlosses?: EntryGloss[];
  /** The leading sense's part-of-speech codes, in the source's order: what the page colours the headword by, as a sentence colours the word. */
  leadPartsOfSpeech?: string[];
  levels: EntryLevel[];
  frequencies: EntryFrequency[];
  sentences?: EntrySentence[];
  sentencePage?: Page;
  /** Its rank among words by Zipf value, when it has one. */
  frequency?: FrequencyRank;
  /** The characters of its forms that have pages, the headword's first and in order: what each means and its readings, for furigana per character. */
  characters?: EntryCharacter[];
  /**
   * The grammar points built on the word (`grammar_point_word`), the point with the most matched sentences first, each
   * with its rating.
   */
  grammar?: (RelatedGrammarPoint & { rating?: number })[];
  mentionedIn?: (RelatedGrammarPoint & { rating?: number })[];
  /**
   * Its written forms the analyzer splits into two or more tokens, each as a sentence's page reads a sentence:
   * the words its spelling is made of, linked to their words and grammar points. The page sets each form and an exact
   * headword by them.
   */
  tokenized?: EntryParts[];
  /** The kana headword's outline when its attested split forms agree on boundaries, links and grammar marks. */
  headwordParts?: EntryParts;
  builtFrom?: (SearchHit & { rating?: number })[];
  builtFromPage?: Page;
  /**
   * The entries of other dictionaries that describe the word, in the order of their IDs, each with its senses and
   * their labels.
   */
  dictionaryEntries?: DictionaryEntry[];
  /**
   * The lexeme's source first, then the sources of its levels, frequencies, sentences, grammar links, parts, and the
   * other dictionaries' entries and the rules or models that linked them.
   */
  sources: Source[];
}

/** Another dictionary's entry for a word (`lexeme_entry`): Wiktionary's, one part of speech under one etymology of a page. */
export interface DictionaryEntry {
  sourceId: string;
  /** The source's ID for the entry: `やばい:adj`, `雨#1:noun`. */
  ref: string;
  /** The part of speech in the source's words: `noun`, `adj`, `intj`. */
  pos: string;
  /** Its senses in the source's order, each with its glosses and its tags in the source's order. */
  senses: { glosses: EntryGloss[]; tags: EntrySenseTag[]; labels?: UsageLabels }[];
}

/** A word's written form as the sentence page reads a sentence: its text, tokens, words and grammar points. */
export interface EntryParts {
  text: string;
  tokens: SentenceToken[];
  words: SentenceWord[];
  grammar: SentenceGrammar[];
}

/** A character in an entry's headword: its first meaning and its readings in the entry's language. */
export interface EntryCharacter {
  text: string;
  meaning?: string;
  /** Its level's rating, from its place among kanji (`characterRating`), when it has one. */
  rating?: number;
  /** On readings, then kun readings, in the source's order. */
  readings: string[];
}

/** A reading of a character in one language, such as an on or kun reading. */
