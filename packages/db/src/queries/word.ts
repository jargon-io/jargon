import { wordRating, zipfOfLevels, zipfOfRating } from "../difficulty.ts";
import { searchText } from "../search.ts";
import { readForms } from "./bounds.ts";
import { entryCharacters } from "./character.ts";
import type { QueryContext, Row } from "./context.ts";
import { mentionedIn } from "./explanation-links.ts";
import { builtFrom, readFormParts } from "./form-parts.ts";
import { frequencyStats } from "./frequency-stats.ts";
import { linkedGrammar } from "./grammar.ts";
import { byLevel, formLevel, ratingLevel, shareCuts } from "./levels.ts";
import type { Feature, ListRequest } from "./node-list.ts";
import { listDetails, nodeList, sentenceFeatures } from "./node-list.ts";
import { listRelation, listWeights } from "./ranking.ts";
import { hiraganaToKatakana, katakanaToHiragana } from "./romaji.ts";
import { groupBy, kanaOnly, mentionFeature, rated, str, wordFeature } from "./shared.ts";
import { selectSources } from "./source.ts";
import type { DictionaryEntry, Entry, EntryGloss, EntrySenseTag, LevelBasis, SearchHit, Tag } from "./types.ts";
import { labelSources, senseLabels, tagKey, wordLabels } from "./usage.ts";
import { formTie, senseDecay, senseScore } from "./wall.ts";

/** The spelling a lexeme is shown by, and its reading when that differs. */
export interface Headword {
  text: string;
  reading?: string;
}

// JMdict tags for a rare, outdated or search-only spelling: form tags, then reading tags.
export const skipFormTags = "'sK', 'rK', 'oK'";

export const skipReadingTags = "'sk', 'rk', 'ok'";

// A lexeme's leading sense: the sense its page lists first, by the score `entry` orders its senses by
// (`senseScore`): its share of the word's sentences with a sense chosen and its place in the source's
// order make its tie, and the level of that share its ease. Ties in the source's order. A word of one sense leads with
// it. Its aliases are its own, so `lexeme` can name a column of an outer `s`.
export const leadSenseQuery = (lexeme: string) => {
  const share = "coalesce(lead_ss.sentences, 0)::float8 / nullif(lead_ls.sentences, 0)";
  const position = `power(${senseDecay}::float8, (row_number() OVER (ORDER BY lead_s.position, lead_s.id) - 1)::float8)`;
  const tie = `CASE WHEN lead_ls.sentences > 0 THEN 0.5 * coalesce(${share}, 0) + 0.5 * ${position} ELSE ${position} END`;
  const level = `1 + ${shareCuts.map((cut) => `(${share} < ${cut})::int`).join(" + ")}`;
  const ease = `CASE WHEN lead_ss.sentences > 0 AND lead_ls.sentences > 0 THEN (5 - (${level}))::float8 / 4 ELSE 0 END`;
  const score = `floor((${listWeights.tie} * (${tie}) + ${listWeights.ease} * (${ease})) * 1000 + 0.5)`;
  return `SELECT id FROM (
      SELECT lead_s.id, lead_s.position, ${score} AS score FROM sense lead_s
      LEFT JOIN sense_sentence_summary lead_ss ON lead_ss.sense_id = lead_s.id
      LEFT JOIN lexeme_sense_summary lead_ls ON lead_ls.lexeme_id = lead_s.lexeme_id
      WHERE lead_s.lexeme_id = ${lexeme}
    ) lead_scored ORDER BY score DESC, position, id LIMIT 1`;
};

export const leadSense = (lexeme: string) => `(${leadSenseQuery(lexeme)})`;

// A sense's parts of speech, in the source's order: a lexeme's leading sense's are what a row and a sentence colour
// its word by.
export const partsOfSpeech = (sense: string) => `(SELECT array_agg(t.tag ORDER BY t.ord) FROM sense_tag t WHERE t.kind = 'pos' AND t.sense_id = ${sense})`;

// A sense's first gloss.
export const firstSenseGloss = (sense: string) => `(SELECT g.text FROM gloss g WHERE g.sense_id = ${sense} ORDER BY g.position LIMIT 1)`;

/**
 * The spelling each lexeme is shown by, and its first reading when that
 * differs. That's the first written form the source doesn't mark rare,
 * outdated or search-only, so ます shows as ます and not as 〼, and の not as
 * 乃. A lexeme whose every form is so marked shows its first. When the first
 * sense is usually written in kana (JMdict's `uk`), it's the first reading
 * that sense applies to, by its reading and spelling restrictions, so 為る
 * shows as する. Search, the entry page, character pages and a sentence's
 * words all head a lexeme with this. One statement answers every ID, so a
 * list doesn't pay a query per lexeme.
 */
export async function readHeadwords(ctx: QueryContext, lexemeIds: number[]): Promise<Map<number, Headword>> {
  if (lexemeIds.length === 0) return new Map();
  const rows = await ctx.all(
    `SELECT ids.value AS lexeme_id, f.text AS form, (
       SELECT r.text FROM sense s
       JOIN sense_tag t ON t.sense_id = s.id AND t.kind = 'usage' AND t.tag = 'uk'
       JOIN reading r ON r.lexeme_id = s.lexeme_id
       WHERE s.id = (SELECT id FROM sense WHERE lexeme_id = ids.value ORDER BY position, id LIMIT 1)
         AND (NOT EXISTS (SELECT 1 FROM sense_reading sr WHERE sr.sense_id = s.id)
           OR EXISTS (SELECT 1 FROM sense_reading sr WHERE sr.sense_id = s.id AND sr.reading_id = r.id))
         AND (NOT EXISTS (SELECT 1 FROM sense_form sf WHERE sf.sense_id = s.id)
           OR EXISTS (SELECT 1 FROM sense_form sf JOIN reading_form rf ON rf.written_form_id = sf.written_form_id
                      WHERE sf.sense_id = s.id AND rf.reading_id = r.id))
         AND NOT EXISTS (SELECT 1 FROM reading_tag rt WHERE rt.reading_id = r.id AND rt.tag IN (${skipReadingTags}))
       ORDER BY r.position LIMIT 1
     ) AS kana, (
       SELECT r.text FROM reading r JOIN reading_form rf ON rf.reading_id = r.id
       WHERE rf.written_form_id = f.id
       ORDER BY EXISTS (SELECT 1 FROM reading_tag t WHERE t.reading_id = r.id AND t.tag IN (${skipReadingTags})),
         r.position, r.id LIMIT 1
     ) AS reading, (
       SELECT r.text FROM reading r WHERE r.lexeme_id = ids.value
       ORDER BY EXISTS (SELECT 1 FROM reading_tag t WHERE t.reading_id = r.id AND t.tag IN (${skipReadingTags})),
         r.position, r.id LIMIT 1
     ) AS first_reading
     FROM unnest($1::int[]) AS ids(value)
     LEFT JOIN written_form f ON f.id = coalesce(
       (SELECT w.id FROM written_form w WHERE w.lexeme_id = ids.value
          AND NOT EXISTS (SELECT 1 FROM written_form_tag wt WHERE wt.written_form_id = w.id AND wt.tag IN (${skipFormTags}))
          AND NOT EXISTS (SELECT 1 FROM reading r JOIN reading_tag rt ON rt.reading_id = r.id
                          WHERE r.lexeme_id = w.lexeme_id AND r.text = w.text AND rt.tag IN (${skipReadingTags}))
        ORDER BY w.position LIMIT 1),
       (SELECT id FROM written_form WHERE lexeme_id = ids.value ORDER BY position, id LIMIT 1))`,
    lexemeIds,
  );
  return new Map(
    rows.map((r): [number, Headword] => {
      const id = Number(r.lexeme_id);
      if (r.kana != null) return [id, { text: str(r.kana) }];
      if (r.form == null) return [id, { text: r.first_reading == null ? "" : str(r.first_reading) }];
      const text = str(r.form);
      return [id, r.reading != null && str(r.reading) !== text ? { text, reading: str(r.reading) } : { text }];
    }),
  );
}

// Each lexeme as a list shows it, in the order asked: two queries for the lot.
export async function hits(ctx: QueryContext, lexemeIds: number[]): Promise<SearchHit[]> {
  if (lexemeIds.length === 0) return [];
  const [headwords, labels, rows] = await Promise.all([
    readHeadwords(ctx, lexemeIds),
    wordLabels(ctx, lexemeIds),
    ctx.all(
      `SELECT l.id, l.source_id, l.source_ref, l.language, ${firstSenseGloss("lead.id")} AS gloss, ${partsOfSpeech("lead.id")} AS pos,
         (SELECT max(value) FROM lexeme_frequency lf WHERE lf.lexeme_id = l.id AND lf.scheme = 'zipf') AS zipf
       FROM lexeme l LEFT JOIN LATERAL (${leadSenseQuery("l.id")}) lead ON true WHERE l.id = ANY($1::int[])`,
      lexemeIds,
    ),
  ]);
  const byId = new Map(rows.map((r) => [Number(r.id), r]));
  return lexemeIds.map((id) => {
    const r = byId.get(id)!;
    const headword = headwords.get(id)!;
    return {
      sourceId: str(r.source_id),
      ref: str(r.source_ref),
      language: str(r.language),
      headword: headword.text,
      reading: headword.reading,
      gloss: r.gloss == null ? undefined : str(r.gloss),
      ...(r.pos == null ? {} : { pos: (r.pos as unknown[]).map(str) }),
      ...(r.zipf == null ? {} : { zipf: Number(r.zipf) }),
      ...(labels.has(id) ? { labels: labels.get(id)! } : {}),
    };
  });
}

/**
 * The lexeme with this stable key and its complete forms, readings, senses and node list. The list includes
 * alternative forms, grammar points built on it, its characters, compounds that use it, and the words and names
 * read as its headword is, the same name in its other spellings, and its sentences, one page as `request` filters them.
 */
export async function readEntry(ctx: QueryContext, sourceId: string, ref: string, request: ListRequest = {}, kind?: "word" | "name"): Promise<Entry | undefined> {
  const [lexeme] = await ctx.all(
    `SELECT l.id, l.source_id, l.source_ref, l.language, l.kind, r.rating
     FROM lexeme l LEFT JOIN lexeme_rating r ON r.lexeme_id = l.id
     WHERE l.source_id = $1 AND l.source_ref = $2 AND ($3::text IS NULL OR l.kind = $3)`,
    sourceId.replaceAll("\0", ""),
    ref.replaceAll("\0", ""),
    kind ?? null,
  );
  if (!lexeme) return undefined;
  const id = Number(lexeme.id);

  const tags = (rows: Row[] = []): Tag[] => rows.map((r) => ({ code: str(r.code), description: str(r.description) }));
  const texts = (rows: Row[] = []): string[] => rows.map((r) => str(r.text));

  const language = str(lexeme.language);
  const [formRows, readingRows, senseRows, levelRows, frequencyRows, spellingSourceRows, [summary], headwords, stats, grammar, mentioned, dictionaries, parts, compounds] = await Promise.all([
    ctx.all("SELECT id, text, script FROM written_form WHERE lexeme_id = $1 ORDER BY position", id),
    ctx.all("SELECT id, text, system FROM reading WHERE lexeme_id = $1 ORDER BY position", id),
    // How many of the word's listed sentences each sense is the chosen one in (`sentence_sense`), for its level: the
    // senses are listed by it, so every sense's count comes before the page.
    ctx.all(
      `SELECT s.id, coalesce(ss.sentences, 0) AS sentences FROM sense s LEFT JOIN sense_sentence_summary ss ON ss.sense_id = s.id
       WHERE s.lexeme_id = $1 ORDER BY s.position, s.id`,
      id,
    ),
    ctx.all("SELECT scheme, level, rank, source_id FROM lexeme_level WHERE lexeme_id = $1 ORDER BY scheme, source_id", id),
    ctx.all(
      `SELECT lf.scheme, lf.value, lf.source_id, f.text AS form FROM lexeme_frequency lf
       LEFT JOIN written_form f ON f.id = lf.written_form_id
       WHERE lf.lexeme_id = $1 ORDER BY lf.scheme DESC, lf.source_id`,
      id,
    ),
    // The sources of its spellings' counts: a word's value is a rule's, divided from them.
    ctx.all(
      `SELECT DISTINCT wf.source_id FROM written_form_frequency wf JOIN written_form f ON f.id = wf.written_form_id
       WHERE f.lexeme_id = $1 ORDER BY wf.source_id`,
      id,
    ),
    // How many sentences list it, and of those how many have one of its senses chosen, and what chose them.
    ctx.all(
      `SELECT l.sentences AS listed, l.source_ids AS listed_by, c.sentences AS chosen, c.source_ids AS chosen_by
       FROM (SELECT $1::int AS id) w LEFT JOIN lexeme_sentence_summary l ON l.lexeme_id = w.id LEFT JOIN lexeme_sense_summary c ON c.lexeme_id = w.id`,
      id,
    ),
    readHeadwords(ctx, [id]),
    frequencyStats(ctx, language),
    linkedGrammar(ctx, { lexeme: id }),
    mentionedIn(ctx, `word:${str(lexeme.source_id)}/${str(lexeme.source_ref)}`),
    dictionaryEntries(ctx, id),
    readFormParts(ctx, id, language),
    builtFrom(ctx, id),
  ]);
  const formIds = formRows.map((f) => Number(f.id));
  const readingIds = readingRows.map((r) => Number(r.id));
  const allSenseIds = senseRows.map((s) => Number(s.id));
  // A word of one sense uses that sense in every listed sentence.
  const listed = Number(summary?.listed ?? 0);
  const oneSense = allSenseIds.length === 1;
  const chosen = oneSense ? listed : Number(summary?.chosen ?? 0);
  const usesOf = new Map(senseRows.map((s) => [Number(s.id), oneSense ? listed : Number(s.sentences)]));
  const numberOf = new Map(allSenseIds.map((senseId, i) => [senseId, i + 1]));
  // Each list's rows for every form, reading or sense at once, then split by its ID.
  const [formTags, formCharacters, formZipfs, readingForms, readingTags, senseTags, glosses, senseForms, senseReadings] = (
    await Promise.all([
      ctx.all(
        `SELECT wt.written_form_id AS of, t.code, t.description FROM written_form_tag wt
         JOIN tag t ON t.source_id = wt.source_id AND t.code = wt.tag
         WHERE wt.written_form_id = ANY($1::int[]) ORDER BY t.code`,
        formIds,
      ),
      ctx.all(
        `SELECT wc.written_form_id AS of, c.text FROM written_form_character wc JOIN character c ON c.codepoint = wc.codepoint
         WHERE wc.written_form_id = ANY($1::int[]) ORDER BY wc.position`,
        formIds,
      ),
      // Each form's own value: its share of its spelling's count, one of the parts the word's value sums,
      // or for a form the word didn't count, its share of the word's uses in the sentences applied to the word's
      // value.
      ctx.all(
        `SELECT written_form_id AS of, value FROM written_form_frequency
         JOIN source s ON s.id = written_form_frequency.source_id
         WHERE written_form_id = ANY($1::int[]) AND scheme = 'zipf' AND s.kind = 'rule'
         ORDER BY value DESC, written_form_frequency.source_id`,
        formIds,
      ),
      ctx.all(
        `SELECT rf.reading_id AS of, f.id FROM reading_form rf JOIN written_form f ON f.id = rf.written_form_id
         WHERE rf.reading_id = ANY($1::int[]) ORDER BY f.position`,
        readingIds,
      ),
      ctx.all(
        `SELECT rt.reading_id AS of, t.code, t.description FROM reading_tag rt
         JOIN tag t ON t.source_id = rt.source_id AND t.code = rt.tag
         WHERE rt.reading_id = ANY($1::int[]) ORDER BY t.code`,
        readingIds,
      ),
      // In the order the source gave them: `ord` numbers the rows as the ingest wrote them.
      ctx.all(
        `SELECT st.sense_id AS of, st.source_id, st.kind, t.code, t.description FROM sense_tag st
         JOIN tag t ON t.source_id = st.source_id AND t.code = st.tag
         WHERE st.sense_id = ANY($1::int[]) ORDER BY st.ord`,
        allSenseIds,
      ),
      ctx.all("SELECT sense_id AS of, text, language, type FROM gloss WHERE sense_id = ANY($1::int[]) ORDER BY position", allSenseIds),
      ctx.all(
        `SELECT sf.sense_id AS of, f.text FROM sense_form sf JOIN written_form f ON f.id = sf.written_form_id
         WHERE sf.sense_id = ANY($1::int[]) ORDER BY f.position`,
        allSenseIds,
      ),
      ctx.all(
        `SELECT sr.sense_id AS of, r.text FROM sense_reading sr JOIN reading r ON r.id = sr.reading_id
         WHERE sr.sense_id = ANY($1::int[]) ORDER BY r.position`,
        allSenseIds,
      ),
    ])
  ).map((rows) => groupBy(rows, "of"));

  const formText = new Map(formRows.map((f) => [Number(f.id), str(f.text)]));
  const sourceForms = formRows.map((f) => ({
    text: str(f.text),
    script: str(f.script),
    tags: tags(formTags!.get(Number(f.id))),
    characters: texts(formCharacters!.get(Number(f.id))),
    ...(formZipfs!.has(Number(f.id)) ? { zipf: Number(formZipfs!.get(Number(f.id))![0]!.value) } : {}),
  }));

  // A form that spells one of the lexeme's readings belongs to that reading alone.
  // Every other form is one a reading could belong to; missing one is a restriction.
  const readingTexts = new Set(readingRows.map((r) => str(r.text)));
  const sharedForms = formRows.filter((f) => !readingTexts.has(str(f.text))).map((f) => Number(f.id));
  const readings = readingRows.map((r) => {
    const ownForms = (readingForms!.get(Number(r.id)) ?? []).map((row) => Number(row.id));
    return {
      text: str(r.text),
      system: str(r.system),
      tags: tags(readingTags!.get(Number(r.id))),
      forms: ownForms.map((f) => formText.get(f) ?? ""),
      restricted: sharedForms.some((f) => !ownForms.includes(f)),
    };
  });

  // The forms by level, the most used first, ties in the source's order, and those with a tag's note or nothing last.
  const forms = byLevel(sourceForms, (form) => formLevel(form, readings));

  const labelsOf = await senseLabels(ctx, "sense", allSenseIds);
  const senseTagsOf = (senseId: number): EntrySenseTag[] =>
    (senseTags!.get(senseId) ?? []).map((t) => ({
      kind: str(t.kind),
      code: str(t.code),
      description: str(t.description),
      ...(labelsOf.get(senseId)?.tags.has(tagKey(t.source_id, t.code)) ? { labelled: true as const } : {}),
    }));
  const glossesOf = (senseId: number): EntryGloss[] =>
    (glosses!.get(senseId) ?? []).map((g) => ({
      text: str(g.text),
      language: str(g.language),
      ...(g.type == null ? {} : { type: str(g.type) }),
    }));
  const senseSources = ((summary?.chosen_by ?? []) as unknown[]).map(str);
  const senses = allSenseIds.map((senseId) => {
    const ofSense = senseTagsOf(senseId);
    const sentences = usesOf.get(senseId)!;
    return {
      number: numberOf.get(senseId)!,
      partsOfSpeech: ofSense.filter((t) => t.kind === "pos").map((t): Tag => ({ code: t.code, description: t.description })),
      tags: ofSense.filter((t) => t.kind !== "pos"),
      glosses: glossesOf(senseId),
      forms: texts(senseForms!.get(senseId)),
      readings: texts(senseReadings!.get(senseId)),
      ...(sentences > 0 && chosen > 0 ? { usage: { sentences, share: sentences / chosen } } : {}),
      ...(labelsOf.has(senseId) ? { labels: labelsOf.get(senseId)!.labels } : {}),
    };
  });
  const [firstSenseId] = allSenseIds;
  const levels = levelRows.map((l) => ({ scheme: str(l.scheme), level: str(l.level), rank: Number(l.rank), sourceId: str(l.source_id) }));
  const hasEstimate = frequencyRows.some((f) => f.scheme === "zipf-estimate");
  const hideUnlistedZipf = hasEstimate || frequencyRows.some((f) => f.scheme === "zipf" && f.form != null);
  const frequencies = frequencyRows
    .filter((f) => f.scheme !== "zipf-estimate" && (!hideUnlistedZipf || f.scheme !== "zipf" || f.form != null))
    .map((f) => ({
      scheme: str(f.scheme),
      value: Number(f.value),
      sourceId: str(f.source_id),
      ...(f.form == null ? {} : { form: str(f.form) }),
    }));

  const lexemeSource = str(lexeme.source_id);
  const [source] = selectSources(ctx, [lexemeSource]);
  if (!source) throw new Error(`lexeme ${id} names a missing source`);
  const others = [
    ...levels.map((l) => l.sourceId),
    ...frequencies.map((f) => f.sourceId),
    ...spellingSourceRows.map((r) => str(r.source_id)),
    ...senseSources,
    ...grammar.sources,
    ...parts.sources,
    ...dictionaries.sources,
    ...labelSources(ctx, [...[...labelsOf.values()].map((l) => l.labels), ...dictionaries.entries.flatMap((e) => e.senses.map((sense) => sense.labels))]),
  ];
  const headword = headwords.get(id)!;
  const [zipf] = frequencies.filter((f) => f.scheme === "zipf")
    .sort((a, b) => b.value - a.value || Number(a.form === undefined) - Number(b.form === undefined));
  const rating = lexeme.rating == null ? undefined : Number(lexeme.rating);
  const storedRating = rating === undefined ? undefined : Math.fround(rating);
  // Match the precision of the dataset's `real` rating column.
  const ratingBasis: LevelBasis = {
    from: zipfOfLevels(levels) !== undefined && storedRating === Math.fround(wordRating(undefined, levels)) ? "level"
      : storedRating === Math.fround(wordRating(undefined)) ? "none" : "sentences",
  };
  const frequency = stats.wordCount === 0
    ? undefined
    : zipf !== undefined
      ? { ...stats.word(zipf.value), ...(zipf.form === undefined ? { derived: { from: "sentences" as const } } : {}) }
      : rating !== undefined && !hasEstimate
        ? { ...stats.word(zipfOfRating(rating)), derived: ratingBasis }
        : undefined;
  // The headword's characters first, for its reading character by character, then the other forms', for their furigana.
  const headwordCharacters = forms.find((f) => f.text === headword.text)?.characters ?? [];
  const characters = await entryCharacters(ctx, [...new Set([...headwordCharacters, ...forms.flatMap((f) => f.characters)])], language);
  const readingList = readings.map((r) => r.text);
  const head = new Set(headwordCharacters);
  const headForm = forms.find((f) => f.text === headword.text);
  const reading = headword.reading ?? (kanaOnly.test(headword.text) ? headword.text : readingList[0]);
  const related = await relatedWords(ctx, id, language, reading, lexeme.kind === "name" && firstSenseId !== undefined ? glossesOf(firstSenseId)[0]?.text : undefined);
  const compoundById = new Map(compounds.map((r) => [Number(r.lexeme_id), r]));
  const homophone = reading !== undefined && readingList.includes(reading) ? reading : undefined;
  // Its senses in the order its page lists them, beside its list: by their score (`senseScore`), ties in the source's
  // order. The first is the leading sense, whose glosses lead the page.
  const ordered = senses.map((sense, i) => ({ sense, i, score: senseScore(sense, i, chosen > 0) })).sort((a, b) => b.score - a.score || a.i - b.i);
  const leadSenseId = ordered[0] && allSenseIds[ordered[0].i];
  const features: Feature[] = [
    // The headword is the page's heading, and a kana form that is a reading is in its furigana: neither is an item.
    ...forms.flatMap((form): Feature[] => {
      if (form.text === headword.text || readingList.includes(form.text)) return [];
      const level = formLevel(form, readings);
      const spelling = readings.filter((r) => r.forms.includes(form.text));
      return [
        {
          kind: "form",
          key: `form/${form.text}`,
          id: form.text,
          relation: "form",
          ...(level === undefined ? {} : { level }),
          tie: formTie(form.zipf, headForm?.zipf),
          readings: spelling.length < readings.length ? spelling.map((r) => r.text) : [],
          // Its place in the source's order: `forms` is sorted by level.
          place: sourceForms.findIndex((f) => f.text === form.text),
        },
      ];
    }),
    ...grammar.ids.map((pointId, i): Feature => {
      const rating = grammar.points[i]!.rating;
      return { kind: "grammar", key: `grammar/${pointId}`, id: pointId, relation: "grammar", ...rated(rating, ratingLevel), tie: listRelation.grammar, readings: [], place: i };
    }),
    // Source order puts points built on the word first. A point that also links it is listed once, as built on it.
    ...mentioned.filter((m) => !grammar.ids.includes(m.id)).map((m, i) => mentionFeature(m, grammar.ids.length + i)),
    ...characters.map((c, i): Feature => {
      const relation = head.has(c.text) ? "headwordCharacter" : "formCharacter";
      return { kind: "character", key: `character/${c.text}`, id: c.text, relation, ...rated(c.rating, ratingLevel), tie: listRelation[relation], readings: [], place: i };
    }),
    ...compounds.map((r, i): Feature => {
      const kana = katakanaToHiragana(str(r.reading ?? ""));
      return {
        ...wordFeature(r, "builtFrom", i),
        readings: readingList.filter((text) => kana.includes(katakanaToHiragana(text))).slice(0, 1),
      };
    }),
    ...related.filter((r) => !compoundById.has(Number(r.lexeme_id))).map((r, i): Feature => ({
      ...wordFeature(r, r.relation, i),
      readings: r.relation === "homophone" && homophone ? [homophone] : [],
    })),
  ];
  const sentences = await sentenceFeatures(ctx, { lexeme: id }, readingList);
  const listSources: string[] = [
    ...((summary?.listed_by ?? []) as unknown[]).map(str),
  ];
  const list = await nodeList(ctx, "entry", features, readingList, request, sentences, async (placed) => {
    const payloads = await listDetails(ctx, placed, { lexeme: id }, listSources);
    for (const f of placed) {
      if (f.relation === "mentionedIn") listSources.push(...mentioned.find((m) => m.id === f.id)!.sources);
      if (f.relation === "builtFrom") listSources.push(...(compoundById.get(Number(f.id))!.source_ids as unknown[]).map(str));
      // With the reading its furigana take, which a form past the page's bound has from nowhere else.
      if (f.kind === "form") payloads.set(f.key, { kind: "form", form: readForms([forms.find((form) => form.text === f.id)!], readings)[0]! });
    }
    return payloads;
  });
  return {
    sourceId: lexemeSource,
    ref: str(lexeme.source_ref),
    language,
    headword: headword.text,
    ...(headword.reading === undefined ? {} : { reading: headword.reading }),
    forms,
    readings,
    senses: ordered.map(({ sense }) => sense),
    list,
    ...(leadSenseId === undefined
      ? {}
      : {
          leadGlosses: glossesOf(leadSenseId),
          leadPartsOfSpeech: senseTagsOf(leadSenseId).filter((t) => t.kind === "pos").map((t) => t.code),
        }),
    levels,
    frequencies,
    ...(frequency === undefined ? {} : { frequency }),
    characters,
    grammar: grammar.points,
    ...(parts.forms.length === 0 ? {} : { tokenized: parts.forms }),
    ...(dictionaries.entries.length > 0 ? { dictionaryEntries: dictionaries.entries } : {}),
    sources: [source, ...selectSources(ctx, [...new Set([...others, ...listSources])].filter((s) => s !== lexemeSource))],
  };
}

/**
 * The words and names read as a word's headword is, matched in hiragana and in katakana: its homophones, 留美 and
 * ルビー beside the name るびー. For a name, with `gloss` its first gloss, the names glossed so too: the same name in its
 * other spellings, ルービ, "Ruby" as well. The easiest first.
 */
export async function relatedWords(ctx: QueryContext, id: number, language: string, reading: string | undefined, gloss: string | undefined): Promise<(Row & { relation: "homophone" | "sameName" })[]> {
  const kana = reading === undefined ? [] : [...new Set([katakanaToHiragana(reading), hiraganaToKatakana(reading)])];
  const rows = await ctx.all(
    `SELECT DISTINCT ON (l.id) l.id AS lexeme_id, l.kind, r.rating, m.relation FROM (
       SELECT lexeme_id, 'homophone' AS relation FROM reading WHERE text = ANY($2::text[])
       UNION ALL
       SELECT s.lexeme_id, 'sameName' FROM gloss g JOIN sense s ON s.id = g.sense_id
       WHERE $4 AND g.tsv @@ phraseto_tsquery('simple', $5) AND lower(g.text) = lower($6)
     ) m JOIN lexeme l ON l.id = m.lexeme_id AND l.language = $3 AND l.id <> $1 LEFT JOIN lexeme_rating r ON r.lexeme_id = l.id
     WHERE m.relation = 'homophone' OR l.kind = 'name'
     ORDER BY l.id, m.relation = 'sameName' DESC`,
    id,
    kana,
    language,
    gloss !== undefined,
    searchText(gloss ?? ""),
    gloss ?? "",
  );
  const rating = (r: Row) => (r.rating == null ? Infinity : Number(r.rating));
  return (rows as (Row & { relation: "homophone" | "sameName" })[]).sort((a, b) => rating(a) - rating(b) || Number(a.lexeme_id) - Number(b.lexeme_id));
}

// The entries of other dictionaries linked to a lexeme, in the order of their IDs, with their senses' glosses and
// tags, and the sources of the entries and of their links.
export async function dictionaryEntries(ctx: QueryContext, lexemeId: number): Promise<{ entries: DictionaryEntry[]; sources: string[] }> {
  const entryRows = await ctx.all(
    `SELECT e.id, e.source_id, e.source_ref, e.pos, array_agg(DISTINCT le.source_id ORDER BY le.source_id) AS linked_by
     FROM lexeme_entry le JOIN entry e ON e.id = le.entry_id WHERE le.lexeme_id = $1 GROUP BY e.id ORDER BY e.id`,
    lexemeId,
  );
  if (entryRows.length === 0) return { entries: [], sources: [] };
  const entryIds = entryRows.map((e) => Number(e.id));
  const senseRows = await ctx.all("SELECT id, entry_id AS of FROM entry_sense WHERE entry_id = ANY($1::int[]) ORDER BY position", entryIds);
  const senseIds = senseRows.map((s) => Number(s.id));
  const [labels, [glosses, tags]] = await Promise.all([senseLabels(ctx, "entry_sense", senseIds), (async () => (
    await Promise.all([
      ctx.all("SELECT entry_sense_id AS of, text, language FROM entry_gloss WHERE entry_sense_id = ANY($1::int[]) ORDER BY position", senseIds),
      ctx.all(
        `SELECT st.entry_sense_id AS of, st.source_id, st.kind, t.code, t.description FROM entry_sense_tag st
         JOIN tag t ON t.source_id = st.source_id AND t.code = st.tag
         WHERE st.entry_sense_id = ANY($1::int[]) ORDER BY st.ord`,
        senseIds,
      ),
    ])
  ).map((rows) => groupBy(rows, "of")))()]);
  const senses = groupBy(senseRows, "of");
  const entries = entryRows.map((e) => ({
    sourceId: str(e.source_id),
    ref: str(e.source_ref),
    pos: str(e.pos),
    senses: (senses.get(Number(e.id)) ?? []).map((sense) => ({
      glosses: (glosses!.get(Number(sense.id)) ?? []).map((g) => ({ text: str(g.text), language: str(g.language) })),
      tags: (tags!.get(Number(sense.id)) ?? []).map((t) => ({
        kind: str(t.kind),
        code: str(t.code),
        description: str(t.description),
        ...(labels.get(Number(sense.id))?.tags.has(tagKey(t.source_id, t.code)) ? { labelled: true as const } : {}),
      })),
      ...(labels.has(Number(sense.id)) ? { labels: labels.get(Number(sense.id))!.labels } : {}),
    })),
  }));
  return { entries, sources: entryRows.flatMap((e) => [str(e.source_id), ...(e.linked_by as unknown[]).map(str)]) };
}
