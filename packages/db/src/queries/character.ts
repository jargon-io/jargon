import type { QueryContext, Row } from "./context.ts";
import { frequencyStats } from "./frequency-stats.ts";
import { linkedGrammar } from "./grammar.ts";
import { ratingLevel } from "./levels.ts";
import { memo, readerMemo } from "./memo.ts";
import type { Feature, ListRequest } from "./node-list.ts";
import { listDetails, nodeList, sentenceFeatures } from "./node-list.ts";
import type { PartFacts, PartFault } from "./parts.ts";
import { linkParts, partFaults, partsOf, partTexts } from "./parts.ts";
import { characterRating, listRelation } from "./ranking.ts";
import { wordsByReading } from "./readings.ts";
import { groupBy, rated, str, wordFeature } from "./shared.ts";
import { selectSources } from "./source.ts";
import { FrequencyStats } from "./stats.ts";
import type { Character, CharacterFact, CharacterHit, CharacterPart, CharacterReading, CharacterStrokes, CharacterVariant, CharacterWord, EntryCharacter, StrokeGroup, VariantKind } from "./types.ts";
import { wordLabels } from "./usage.ts";
import { firstSenseGloss, leadSenseQuery, partsOfSpeech, readHeadwords } from "./word.ts";

/** Rows on one page of a character's words: two columns of 8 on its page. */
export const characterWordPageSize = 16;

/** For each page a part's tile leads to, the characters whose page shows the tile, and the sources of their strokes. */
export type PartIndex = Map<string, { characters: CharacterPart[]; sourceIds: Set<string> }>;

/**
 * The variant types a character page lists first, in order, by source: forms of the same character in another script
 * or shape, then forms that share a meaning, then KANJIDIC2's untyped variants. A type not listed comes last.
 */
export const variantOrder = [
  "kJapaneseOldVariant",
  "kJapaneseNewVariant",
  "kTraditionalVariant",
  "kSimplifiedVariant",
  "kZVariant",
  "kSemanticVariant",
  "kSpecializedSemanticVariant",
  "variant",
];

/**
 * The variant types that make two characters one character in two shapes, whose page lists the characters built on the
 * other: 会's lists 會's. A semantic variant is another character with the meaning, and KANJIDIC2's are loose.
 */
export const sameCharacterVariants = new Set(["kJapaneseOldVariant", "kJapaneseNewVariant", "kTraditionalVariant", "kSimplifiedVariant", "kZVariant"]);

/** Which page of a character's other lists to answer: the characters it's a part of, and its sentences. */
export interface CharacterPages {
  partOf?: number;
  sentences?: number;
}

// The lexemes with a written form that uses the character `$1` names, once per form.
export const characterLexemes = `SELECT f.lexeme_id FROM written_form_character wc
  JOIN written_form f ON f.id = wc.written_form_id WHERE wc.codepoint = $1`;

/**
 * A character's strokes as a tree, from its `character_stroke_group` rows in `number` order and its `character_stroke`
 * rows in stroke order. The root is the character, whatever its group names: KanjiVG's 橅 names 機.
 */
export function strokeTree(text: string, groupRows: Record<string, unknown>[], strokeRows: Record<string, unknown>[]): StrokeGroup {
  const groups = new Map<number, StrokeGroup>();
  for (const r of groupRows) {
    const group: StrokeGroup = {
      ...(r.element == null ? {} : { element: String(r.element) }),
      ...(r.position == null ? {} : { position: String(r.position) }),
      ...(r.part == null ? {} : { part: Number(r.part) }),
      ...(r.original == null ? {} : { original: String(r.original) }),
      // The radical in the general system, the one KANJIDIC2 and the dictionaries list.
      ...(r.radical === "general" ? { radical: true } : {}),
      strokes: [],
      parts: [],
    };
    groups.set(Number(r.number), group);
    if (r.parent != null) groups.get(Number(r.parent))!.parts.push(group);
  }
  for (const r of strokeRows) groups.get(Number(r.group_number))!.strokes.push(String(r.path));
  return { ...groups.get(0)!, element: text };
}

/** The facts `linkParts` reads, by text, from rows of `text`, `meaning` and `written`. */
export function partFacts(rows: Record<string, unknown>[]): Map<string, PartFacts> {
  return new Map(rows.map((r) => [String(r.text), { ...(r.meaning == null ? {} : { meaning: String(r.meaning) }), written: Boolean(r.written) }]));
}

/** Characters whose words grouped by reading a dictionary keeps, the most recently asked. */
export const readingGroupCache = 200;

/** A character with its level's rating from its place among kanji (`characterRating`), when it has one. */
export function withRating<T extends { text: string }>(character: T, stats: FrequencyStats): T & { rating?: number } {
  const rating = characterRating(stats.kanji(character.text)?.rank);
  return rating === undefined ? character : { ...character, rating };
}

export async function characterTexts(ctx: QueryContext, codepoints: number[]): Promise<Map<number, string>> {
  if (codepoints.length === 0) return new Map();
  const rows = await ctx.all("SELECT codepoint, text FROM character WHERE codepoint = ANY($1::int[])", codepoints);
  return new Map(rows.map((r) => [Number(r.codepoint), str(r.text)]));
}

// The characters with these texts as a list shows them, each with its readings and meanings in one language, the first
// that has readings, or else meanings, and the sources of what it shows, by text. Three queries for the lot.
export async function characterHits(ctx: QueryContext, texts: string[]): Promise<Map<string, { hit: CharacterHit; sourceIds: string[] }>> {
  if (texts.length === 0) return new Map();
  const chars = await ctx.all("SELECT codepoint, text, source_id FROM character WHERE text = ANY($1::text[])", texts);
  const codepoints = chars.map((c) => Number(c.codepoint));
  const [readings, meanings] = await Promise.all([
    ctx.all(
      `SELECT codepoint, language, text, source_id FROM character_reading WHERE codepoint = ANY($1::int[]) AND type IN ('on', 'kun')
       ORDER BY codepoint, language, CASE WHEN type = 'on' THEN 0 ELSE 1 END, position, source_id`,
      codepoints,
    ),
    ctx.all(
      `SELECT codepoint, language, text, source_id FROM character_meaning WHERE codepoint = ANY($1::int[]) AND gloss_language = 'en'
       ORDER BY codepoint, language, position, source_id`,
      codepoints,
    ),
  ]);
  const [readingsOf, meaningsOf] = [groupBy(readings, "codepoint"), groupBy(meanings, "codepoint")];
  return new Map(
    chars.map((char) => {
      const [own, glosses] = [readingsOf.get(Number(char.codepoint)) ?? [], meaningsOf.get(Number(char.codepoint)) ?? []];
      const language = own[0]?.language ?? glosses[0]?.language;
      const inLanguage = (rows: Row[]) => rows.filter((r) => r.language === language);
      const hit: CharacterHit = {
        text: str(char.text),
        ...(language == null ? {} : { language: str(language) }),
        readings: inLanguage(own).map((r) => str(r.text)),
        meanings: inLanguage(glosses).map((m) => str(m.text)),
      };
      return [str(char.text), { hit, sourceIds: [str(char.source_id), ...[...inLanguage(own), ...inLanguage(glosses)].map((r) => str(r.source_id))] }];
    }),
  );
}

/**
 * The character with this text, or undefined, with its list (`#nodeList`): the words and names written with it, the
 * characters built on it, the grammar points written with it and its sentences, one page of them as `request` filters
 * them. A word or a sentence names the reading its kana read the character by (`wordsByReading`).
 */
export async function readCharacter(ctx: QueryContext, text: string, request: ListRequest = {}): Promise<Character | undefined> {
  const [char] = await ctx.all("SELECT codepoint, text, source_id FROM character WHERE text = $1", text.replaceAll("\0", ""));
  if (!char) return undefined;
  const codepoint = Number(char.codepoint);

  const readingQuery = ctx.all(
    `SELECT language, type, system, text, source_id FROM character_reading WHERE codepoint = $1
     ORDER BY language, CASE type WHEN 'on' THEN 0 WHEN 'kun' THEN 1 WHEN 'nanori' THEN 2 ELSE 3 END, type, position, source_id`,
    codepoint,
  );
  // Each reading once: the same text from two sources or languages would split its words' group.
  const wordReadingsQuery = readingQuery.then((rows) => [...new Set(rows.filter((r) => r.type === "on" || r.type === "kun").map((r) => str(r.text)))]);
  const [readingRows, wordReadings, wordRows, meaningRows, strokeRows, levelRows, wordSourceRows, frequencySourceRows, stats, strokes, partIndex, [sentenceSummary], variants, grammar] = await Promise.all([
    readingQuery,
    wordReadingsQuery,
    characterWords(ctx, codepoint),
    ctx.all(
      `SELECT language, gloss_language, text, source_id FROM character_meaning WHERE codepoint = $1
       ORDER BY language, gloss_language, source_id, position`,
      codepoint,
    ),
    ctx.all("SELECT language, count, source_id FROM character_stroke_count WHERE codepoint = $1 ORDER BY language, source_id", codepoint),
    ctx.all(
      `SELECT language, scheme, level, rank, source_id FROM character_level WHERE codepoint = $1
       ORDER BY language, scheme, source_id`,
      codepoint,
    ),
    // The sources of every word and its order, not only this page's, so they hold from page to page.
    ctx.all(`SELECT DISTINCT source_id FROM lexeme WHERE id IN (${characterLexemes}) ORDER BY source_id`, codepoint),
    ctx.all(
      `SELECT source_id FROM lexeme_frequency WHERE scheme IN ('zipf', 'common') AND lexeme_id IN (${characterLexemes})
       UNION
       SELECT wf.source_id FROM written_form_frequency wf JOIN written_form f ON f.id = wf.written_form_id
       WHERE f.lexeme_id IN (${characterLexemes})
       ORDER BY source_id`,
      codepoint,
    ),
    frequencyStats(ctx, "ja"),
    readStrokes(ctx, codepoint),
    readPartIndex(ctx),
    ctx.all("SELECT source_ids FROM character_sentence_summary WHERE codepoint = $1", codepoint),
    readVariants(ctx, codepoint),
    linkedGrammar(ctx, { codepoint }),
  ]);
  const holders = partIndex.get(str(char.text));
  const partOfAll = holders?.characters ?? [];
  // The characters built on each variant that is this character in another shape, less those built on it too.
  const own = new Set([str(char.text), ...partOfAll.map((c) => c.text)]);
  const variantHolders = variants
    .filter((v) => v.kinds.some((k) => sameCharacterVariants.has(k.type)))
    .map((v) => ({ variant: v, holders: partIndex.get(v.text) }))
    .filter((v) => v.holders !== undefined);
  // A character two variants are part of is listed once, under the first.
  const variantPartOf = variantHolders.flatMap(({ holders }) => {
    const characters = holders!.characters.filter((c) => !own.has(c.text));
    for (const c of characters) own.add(c.text);
    return characters;
  });
  // Each word by the reading it reads the character as, by its kana (`wordsByReading`).
  const words = wordRows.map((r, i) => ({ ...wordFeature(r, "characterWord", i), headword: str(r.form), form: str(r.form), ...(r.reading == null ? {} : { reading: str(r.reading) }) }));
  const groups = new Map(wordsByReading(str(char.text), wordReadings, words).map((g) => [g.reading, g.words]));
  for (const [reading, group] of groups) for (const word of group) if (reading !== undefined) word.readings = [reading];
  const readings: CharacterReading[] = readingRows.map((r) => {
    const type = str(r.type);
    const words = type === "on" || type === "kun" ? (groups.get(str(r.text))?.length ?? 0) : undefined;
    return {
      language: str(r.language),
      type,
      system: str(r.system),
      text: str(r.text),
      ...(words === undefined ? {} : { words }),
      sourceId: str(r.source_id),
    };
  });
  const frequency = stats.kanji(str(char.text));
  const meanings = meaningRows.map((m) => ({
    language: str(m.language),
    glossLanguage: str(m.gloss_language),
    text: str(m.text),
    sourceId: str(m.source_id),
  }));
  const facts: CharacterFact[] = [
    ...strokeRows.map((r) => ({ language: str(r.language), scheme: "strokes", value: str(r.count), sourceId: str(r.source_id) })),
    ...levelRows.map((r) => ({
      language: str(r.language),
      scheme: str(r.scheme),
      value: str(r.level),
      rank: Number(r.rank),
      sourceId: str(r.source_id),
    })),
  ];
  const dataSources = [str(char.source_id), ...[...readings, ...meanings, ...facts].map((r) => r.sourceId), ...(strokes?.sourceIds ?? [])];
  // Credit the sources of the character parts and their meanings.
  const holderSources = (h: (typeof variantHolders)[number]["holders"]) => (h ? [...h.sourceIds] : []);
  const partOfSources = holderSources(holders);
  const variantSources = variants.flatMap((v) => v.kinds.map((k) => k.sourceId));
  const sourceIds = [
    ...new Set([
      ...dataSources,
      ...wordSourceRows.map((r) => str(r.source_id)),
      ...frequencySourceRows.map((r) => str(r.source_id)),
      ...variantSources,
      ...partOfSources,
      ...((sentenceSummary?.source_ids as string[] | undefined) ?? []).map(str),
      ...grammar.sources,
    ]),
  ];
  const features: Feature[] = [
    ...words,
    ...partOfAll.map((c, i): Feature => ({ kind: "character", key: `character/${c.text}`, id: c.text, relation: "partOf", ...rated(c.rating, ratingLevel), tie: listRelation.partOf, readings: [], place: i })),
    ...variantPartOf.map((c, i): Feature => ({ kind: "character", key: `character/${c.text}`, id: c.text, relation: "variantPartOf", ...rated(c.rating, ratingLevel), tie: listRelation.variantPartOf, readings: [], place: partOfAll.length + i })),
    ...grammar.ids.map((pointId, i): Feature => ({ kind: "grammar", key: `grammar/${pointId}`, id: pointId, relation: "grammar", ...rated(grammar.points[i]!.rating, ratingLevel), tie: listRelation.grammar, readings: [], place: i })),
  ];
  const sentences = await sentenceFeatures(ctx, { character: codepoint, text: str(char.text) }, wordReadings);
  const list = await nodeList(ctx, "character", features, wordReadings, request, sentences, (placed) => {
    // A character built on another shape is credited, with that shape's holders, on a page that shows it.
    const shown = new Set(placed.flatMap((f) => (f.relation === "variantPartOf" ? [f.id] : [])));
    for (const v of variantHolders) if (v.holders!.characters.some((c) => shown.has(c.text))) sourceIds.push(...holderSources(v.holders));
    return listDetails(ctx, placed, { character: codepoint, text: str(char.text) }, sourceIds);
  });
  const sources = selectSources(ctx, sourceIds).toSorted((a, b) => sourceIds.indexOf(a.id) - sourceIds.indexOf(b.id));

  return {
    text: str(char.text),
    codepoint,
    readings,
    meanings,
    facts,
    list,
    ...(frequency === undefined ? {} : { frequency }),
    ...(strokes === undefined ? {} : { strokes: strokes.strokes }),
    variants,
    grammar: grammar.points,
    sources,
  };
}

// The character's other forms, each with every kind its sources call it, read both ways: a row that names this
// character as another's variant counts by its type's inverse, so 會's page shows 会 as 会's shows 會. A source that
// names the character as its own variant, as Unihan names 会 its own traditional form, adds nothing here. In
// `variantOrder` by each form's first kind, then by codepoint.
export async function readVariants(ctx: QueryContext, codepoint: number): Promise<CharacterVariant[]> {
  const rows = await ctx.all(
    `SELECT v.codepoint, v.text, cv.source_id, cv.type FROM character_variant cv JOIN character v ON v.codepoint = cv.variant_codepoint
     WHERE cv.codepoint = $1 AND cv.variant_codepoint <> $1
     UNION
     SELECT c.codepoint, c.text, cv.source_id, t.inverse FROM character_variant cv JOIN character c ON c.codepoint = cv.codepoint
     JOIN character_variant_type t ON t.source_id = cv.source_id AND t.type = cv.type
     WHERE cv.variant_codepoint = $1 AND cv.codepoint <> $1`,
    codepoint,
  );
  const rank = (type: string) => (variantOrder.includes(type) ? variantOrder.indexOf(type) : variantOrder.length);
  const byText = new Map<string, { codepoint: number; kinds: VariantKind[] }>();
  for (const r of rows) {
    const form = byText.get(str(r.text)) ?? { codepoint: Number(r.codepoint), kinds: [] };
    byText.set(str(r.text), form);
    form.kinds.push({ sourceId: str(r.source_id), type: str(r.type) });
  }
  return [...byText]
    .map(([text, { codepoint, kinds }]) => ({
      text,
      codepoint,
      kinds: kinds.toSorted((a, b) => rank(a.type) - rank(b.type) || a.sourceId.localeCompare(b.sourceId)),
    }))
    .toSorted((a, b) => rank(a.kinds[0]!.type) - rank(b.kinds[0]!.type) || a.codepoint - b.codepoint)
    .map(({ text, kinds }) => ({ text, kinds }));
}

// The character's strokes from the first source and language that draw it, as a tree of groups as the source nests
// them, and the parts it's built from, its components once split ones are joined (`joinParts`), that have a page,
// with the first English meaning of each. A part no word is written with, or with no meaning, that KanjiVG names a
// form of another character leads to that character's page and takes its meaning: 氵's page has KANJIDIC2's radical
// glosses and no words, and 水 has its words. `sourceIds` are the strokes' source, then the meanings'.
export async function readStrokes(ctx: QueryContext, codepoint: number): Promise<{ strokes: CharacterStrokes; sourceIds: string[] } | undefined> {
  const [first] = await ctx.all(
    "SELECT language, source_id FROM character_stroke_group WHERE codepoint = $1 AND number = 0 ORDER BY language, source_id LIMIT 1",
    codepoint,
  );
  if (!first) return undefined;
  const key = [codepoint, str(first.language), str(first.source_id)] as const;
  const [groupRows, strokeRows] = await Promise.all([
    ctx.all(
      `SELECT number, parent, element, original, position, part, radical FROM character_stroke_group
       WHERE codepoint = $1 AND language = $2 AND source_id = $3 ORDER BY number`,
      ...key,
    ),
    ctx.all("SELECT group_number, path FROM character_stroke WHERE codepoint = $1 AND language = $2 AND source_id = $3 ORDER BY number", ...key),
  ]);
  const group = strokeTree(String.fromCodePoint(codepoint), groupRows, strokeRows);
  const texts = partTexts(group);
  const partRows =
    texts.length === 0
      ? []
      : await ctx.all(
          `SELECT c.text, m.text AS meaning, m.source_id,
             EXISTS (SELECT 1 FROM written_form_character wc WHERE wc.codepoint = c.codepoint) AS written
           FROM character c
           LEFT JOIN LATERAL (SELECT text, source_id FROM character_meaning
             WHERE codepoint = c.codepoint AND gloss_language = 'en' ORDER BY language, source_id, position LIMIT 1) m ON true
           WHERE c.text = ANY($1)`,
          texts,
        );
  const parts = linkParts(group, partFacts(partRows));
  // The meanings' sources: those of the pages the parts lead to.
  const shown = new Set(parts.filter((p) => p.meaning !== undefined).map((p) => p.page ?? p.text));
  const meaningSources = [...new Set(partRows.filter((r) => r.source_id != null && shown.has(str(r.text))).map((r) => str(r.source_id)))];
  return { strokes: { sourceId: key[2], group, parts }, sourceIds: [key[2], ...meaningSources] };
}

// Every character the dataset draws, as a tree of its strokes from the first source and language that draw it, as a
// character's page reads them, with that source; and the facts `linkParts` reads for every character.
export async function drawn(ctx: QueryContext): Promise<{ characters: { group: StrokeGroup; sourceId: string }[]; facts: Map<string, PartFacts>; meaningSources: Map<string, string> }> {
  const first = `SELECT DISTINCT ON (codepoint) codepoint, language, source_id FROM character_stroke_group WHERE number = 0
    ORDER BY codepoint, language, source_id`;
  const [groupRows, strokeRows, factRows] = await Promise.all([
    ctx.all(`SELECT g.codepoint, g.source_id, number, parent, element, original, position, part, radical FROM character_stroke_group g
      JOIN (${first}) f USING (codepoint, language, source_id) ORDER BY g.codepoint, number`),
    ctx.all(`SELECT s.codepoint, group_number, path FROM character_stroke s
      JOIN (${first}) f USING (codepoint, language, source_id) ORDER BY s.codepoint, number`),
    ctx.all(`SELECT c.text, m.text AS meaning, m.source_id AS meaning_source,
        EXISTS (SELECT 1 FROM written_form_character wc WHERE wc.codepoint = c.codepoint) AS written
      FROM character c
      LEFT JOIN LATERAL (SELECT text, source_id FROM character_meaning
        WHERE codepoint = c.codepoint AND gloss_language = 'en' ORDER BY language, source_id, position LIMIT 1) m ON true`),
  ]);
  const strokes = groupBy(strokeRows, "codepoint");
  const characters = [...groupBy(groupRows, "codepoint")].map(([codepoint, rows]) => ({
    group: strokeTree(String.fromCodePoint(codepoint), rows, strokes.get(codepoint) ?? []),
    sourceId: str(rows[0]!.source_id),
  }));
  const meaningSources = new Map(factRows.flatMap((row) =>
    row.meaning_source == null ? [] : [[str(row.text), str(row.meaning_source)] as const]));
  return { characters, facts: partFacts(factRows), meaningSources };
}

/**
 * Every character the dataset draws, with the faults of the parts its page shows (`partFaults`), from the strokes of
 * the first source and language that draw it, as a character's page reads them.
 */
export async function readPartAudit(ctx: QueryContext): Promise<{ text: string; faults: PartFault[] }[]> {
  const { characters, facts } = await drawn(ctx);
  return characters.map(({ group }) => ({ text: group.element!, faults: partFaults(group, partsOf(group), linkParts(group, facts), facts) }));
}

/**
 * For each page a part's tile leads to, the characters whose page shows that tile, the most common kanji first, then
 * by codepoint: the reverse of every character's parts, by the rule its page links them with (`linkParts`). 隹's 亻
 * leads to 人, so 人's page lists 隹; 準's 氵 leads to 水, so 水's lists 準. Built once, from every drawn character
 *; it is cached per dataset.
 */
export function readPartIndex(ctx: QueryContext): Promise<PartIndex> {
  return cachedPartIndex(ctx);
}

export const cachedPartIndex = readerMemo((ctx: QueryContext) => memo(() =>
  Promise.all([drawn(ctx), frequencyStats(ctx, "ja")]).then(([{ characters, facts, meaningSources }, stats]) => {
    const index: PartIndex = new Map();
    for (const { group, sourceId } of characters) {
      for (const part of linkParts(group, facts)) {
        const page = part.page ?? part.text;
        if (page === group.element) continue;
        const holders = index.get(page) ?? { characters: [], sourceIds: new Set<string>() };
        index.set(page, holders);
        if (holders.characters.some((c) => c.text === group.element)) continue;
        const meaning = facts.get(group.element!)?.meaning;
        const rating = characterRating(stats.kanji(group.element!)?.rank);
        holders.characters.push({ text: group.element!, ...(meaning === undefined ? {} : { meaning }), ...(rating === undefined ? {} : { rating }) });
        holders.sourceIds.add(sourceId);
        const meaningSource = meaningSources.get(group.element!);
        if (meaningSource !== undefined) holders.sourceIds.add(meaningSource);
      }
    }
    const rank = (text: string) => stats.kanji(text)?.rank ?? Infinity;
    for (const holders of index.values()) {
      holders.characters.sort((a, b) => rank(a.text) - rank(b.text) || a.text.codePointAt(0)! - b.text.codePointAt(0)!);
    }
    return index;
  }),
));

// Every lexeme with a written form that uses the character, most frequent first: its kind and rating, and its first
// form with the character and that form's first reading, which `wordsByReading` reads the character's reading from. A
// word with an estimate has no counted spelling to rank by, so it ranks by its own value. `written_form_character` is
// indexed by codepoint, so this reads only the forms that use the character: 人 is in about 3,600.
export async function characterWords(ctx: QueryContext, codepoint: number): Promise<Row[]> {
  return ctx.all(
    `SELECT * FROM (SELECT u.lexeme_id, l.kind, r.rating, (
       SELECT f.text FROM written_form f JOIN written_form_character wc ON wc.written_form_id = f.id AND wc.codepoint = $1
       WHERE f.lexeme_id = u.lexeme_id ORDER BY f.position LIMIT 1
     ) AS form, (
       SELECT r.text FROM written_form f JOIN written_form_character wc ON wc.written_form_id = f.id AND wc.codepoint = $1
       JOIN reading_form rf ON rf.written_form_id = f.id JOIN reading r ON r.id = rf.reading_id
       WHERE f.lexeme_id = u.lexeme_id ORDER BY f.position, r.position LIMIT 1
     ) AS reading,
     coalesce(sr.zipf, (SELECT max(lf.value) FROM lexeme_frequency lf WHERE lf.lexeme_id = u.lexeme_id AND lf.scheme = 'zipf')) AS zipf, sr.counted_nth AS nth,
     EXISTS (SELECT 1 FROM lexeme_frequency lf WHERE lf.lexeme_id = u.lexeme_id AND lf.scheme = 'common') AS common
     FROM (SELECT DISTINCT lexeme_id FROM (${characterLexemes}) f) u
     JOIN lexeme l ON l.id = u.lexeme_id LEFT JOIN lexeme_rating r ON r.lexeme_id = u.lexeme_id
     LEFT JOIN spelling_rank sr ON sr.lexeme_id = u.lexeme_id AND sr.counted) w
     ORDER BY zipf IS NULL, zipf DESC, nth, common DESC, lexeme_id`,
    codepoint,
  );
}

// Each lexeme as a character page lists it: its headword, its first written form that uses the character, its Zipf value and its rating.
export async function characterWordDetails(ctx: QueryContext, ids: number[], codepoint: number): Promise<CharacterWord[]> {
  if (ids.length === 0) return [];
  const [headwords, labels, details] = await Promise.all([
    readHeadwords(ctx, ids),
    wordLabels(ctx, ids),
    ctx.all(
      `SELECT l.id, l.source_id, l.source_ref, l.language, f.text AS form, (
         SELECT r.text FROM reading r JOIN reading_form rf ON rf.reading_id = r.id
         WHERE rf.written_form_id = f.id ORDER BY r.position LIMIT 1
       ) AS reading, ${firstSenseGloss("lead.id")} AS gloss, ${partsOfSpeech("lead.id")} AS pos,
       (SELECT max(value) FROM lexeme_frequency lf WHERE lf.lexeme_id = l.id AND lf.scheme = 'zipf') AS zipf,
       (SELECT r.rating FROM lexeme_rating r WHERE r.lexeme_id = l.id) AS rating
       FROM lexeme l LEFT JOIN LATERAL (
         SELECT f.id, f.text FROM written_form f
         JOIN written_form_character wc ON wc.written_form_id = f.id AND wc.codepoint = $2
         WHERE f.lexeme_id = l.id ORDER BY f.position LIMIT 1
       ) f ON true
       LEFT JOIN LATERAL (${leadSenseQuery("l.id")}) lead ON true
       WHERE l.id = ANY($1::int[])`,
      ids,
      codepoint,
    ),
  ]);
  const byId = new Map(details.map((r) => [Number(r.id), r]));
  const character = String.fromCodePoint(codepoint);
  return ids.map((id): CharacterWord => {
    const r = byId.get(id)!;
    const headword = headwords.get(id)!;
    const formText = str(r.form);
    const readingText = r.reading == null ? undefined : str(r.reading);
    return {
      sourceId: str(r.source_id),
      ref: str(r.source_ref),
      language: str(r.language),
      headword: headword.text,
      form: formText,
      ...(readingText === undefined || readingText === formText || readingText === headword.text ? {} : { reading: readingText }),
      ...(r.gloss == null ? {} : { gloss: str(r.gloss) }),
      ...(r.pos == null ? {} : { pos: (r.pos as unknown[]).map(str) }),
      mark: character,
      ...(r.zipf == null ? {} : { zipf: Number(r.zipf) }),
      ...(r.rating == null ? {} : { rating: Math.round(Number(r.rating)) }),
      ...(labels.has(id) ? { labels: labels.get(id)! } : {}),
    };
  });
}

// The characters of a headword, each with its first meaning and its on and kun readings in `language`.
export async function entryCharacters(ctx: QueryContext, texts: string[], language: string): Promise<EntryCharacter[]> {
  if (texts.length === 0) return [];
  // Each rated by its rank among Japanese kanji, as its own page is.
  const stats = await frequencyStats(ctx, "ja");
  const rows = await ctx.all(
    `SELECT c.text, (
       SELECT m.text FROM character_meaning m WHERE m.codepoint = c.codepoint AND m.language = $2
       ORDER BY m.gloss_language <> 'en', m.source_id, m.position LIMIT 1
     ) AS meaning, ARRAY(
       SELECT r.text FROM character_reading r WHERE r.codepoint = c.codepoint AND r.language = $2 AND r.type IN ('on', 'kun')
       ORDER BY CASE r.type WHEN 'on' THEN 0 ELSE 1 END, r.position, r.source_id
     ) AS readings
     FROM character c WHERE c.text = ANY($1::text[])`,
    texts,
    language,
  );
  const byText = new Map(rows.map((r) => [str(r.text), r]));
  return texts.flatMap((text) => {
    const r = byText.get(text);
    if (!r) return [];
    return [withRating({ text, ...(r.meaning == null ? {} : { meaning: str(r.meaning) }), readings: (r.readings as unknown[]).map(str) }, stats)];
  });
}
