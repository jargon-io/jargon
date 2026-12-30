import { wordRating } from "../difficulty.ts";
import { inflection, shortCausative } from "../japanese/inflection.ts";
import { mediaBaseUrl, pinnedSpeechName, slowSpeechName, slowSpeechRates } from "../speech-files.ts";
import { entryCharacters } from "./character.ts";
import type { QueryContext, Row } from "./context.ts";
import { crowding, levelStarts } from "./distribution.ts";
import { grammarSummaries, listedPoint, pointUses } from "./grammar.ts";
import type { Level } from "./levels.ts";
import { memoBy, readerMemo } from "./memo.ts";
import type { ListRequest } from "./node-list.ts";
import { readTokens, shownToken } from "./read-token.ts";
import { sentenceRelatedList, similar } from "./sentence-relations.ts";
import { orderedSentenceTokens, sentenceGrammarLinks, sentenceWordLinks } from "./sentence-sql.ts";
import { groupBy, str } from "./shared.ts";
import { selectSources } from "./source.ts";
import type { Distribution, EntrySentence, Sentence, SentenceDetail, SentenceGrammar, SentencePicture, SentenceSpeech, SentenceToken, SentenceWord } from "./types.ts";
import { sentenceLabels, sentenceSources } from "./usage.ts";
import { firstSenseGloss, leadSense, partsOfSpeech, readHeadwords, senseNotes } from "./word.ts";

// Collect the runs of each lexeme in each sense, in sentence order.
function wordUses(rows: Row[]): { lexemeId: number; row: Row; positions: number[]; runs: { position: number; length: number }[] }[] {
  const words = new Map<string, { lexemeId: number; row: Row; positions: Set<number>; runs: { position: number; length: number }[] }>();
  for (const row of rows) {
    const lexemeId = Number(row.lexeme_id);
    const key = `${lexemeId}:${row.sense_id ?? ""}`;
    const word = words.get(key) ?? { lexemeId, row, positions: new Set<number>(), runs: [] };
    const position = Number(row.position);
    const length = Number(row.length);
    word.runs.push({ position, length });
    for (let p = position; p < position + length; p++) word.positions.add(p);
    words.set(key, word);
  }
  return [...words.values()]
    .map(({ positions, runs, ...word }) => ({
      ...word, positions: [...positions].sort((a, b) => a - b),
      runs: runs.sort((a, b) => a.position - b.position || b.length - a.length),
    }))
    .sort((a, b) => a.positions[0]! - b.positions[0]!);
}

/** The sources of the tokens, chosen translations and media for these sentences. */
export async function modelSources(ctx: QueryContext, sentenceIds: number[]): Promise<string[]> {
  if (sentenceIds.length === 0) return [];
  return (
    await ctx.all(
      `SELECT source_id FROM sentence_token WHERE sentence_id = ANY($1::int[])
       UNION SELECT source_id FROM sentence_span WHERE sentence_id = ANY($1::int[])
       UNION SELECT source_id FROM sentence_sense WHERE sentence_id = ANY($1::int[])
       UNION SELECT source_id FROM grammar_point_match WHERE sentence_id = ANY($1::int[])
       UNION SELECT source_id FROM translation_choice WHERE sentence_id = ANY($1::int[])
       UNION SELECT unnest(ARRAY[m.source_id, l.source_id]) FROM sentence_media l JOIN media m ON m.id = l.media_id
       WHERE l.sentence_id = ANY($1::int[]) AND l.role = 'speech' AND m.file_url ~ '^https?://' ORDER BY source_id`,
      sentenceIds,
    )
  ).map((r) => str(r.source_id));
}

export function mediaUrl(m: Row): string | undefined {
  const url = str(m.file_url);
  if (!/^https?:\/\//.test(url)) return undefined;
  const base = process.env.JARGON_MEDIA_BASE_URL?.replace(/\/+$/, "");
  const defaultBase = `${mediaBaseUrl}/`;
  return base && /^https?:\/\//.test(base) && url.startsWith(defaultBase)
    ? `${base}/${url.slice(defaultBase.length)}`
    : url;
}

function slowUrls(m: Row, url: string): SentenceSpeech["slowUrls"] {
  const original = pinnedSpeechName(str(m.file_url));
  if (!original) return undefined;
  const base = url.slice(0, -original.length);
  return Object.fromEntries(slowSpeechRates.map((rate) => [rate, `${base}${slowSpeechName(original, rate)}`]));
}

// Sentences with their translations and their tokens, in the order asked: a token `marks` picks is marked, every other linked token links to its entry.
// With `uses`, each includes its words and grammar points for list colouring.
export async function linkedSentences(ctx: QueryContext,
  sentenceIds: number[],
  marks: (sentenceId: number, position: number, lexemeId: number | undefined, text: string) => boolean,
  uses = true,
  markedPoints?: ReadonlySet<number>,
): Promise<EntrySentence[]> {
  if (sentenceIds.length === 0) return [];
  const [rows, tokens, translated, words, matches, speech, labels] = await Promise.all([
    ctx.all(
      `SELECT s.*, r.rating, r.level, src.kind, p.model_name FROM sentence s JOIN source src ON src.id = s.source_id LEFT JOIN producer p ON p.source_id = s.source_id
       LEFT JOIN sentence_rating r ON r.sentence_id = s.id WHERE s.id = ANY($1::int[])`,
      sentenceIds,
    ),
    ctx.all(
      `SELECT t.sentence_id, t.position, t.surface, t.reading, t.pos, t.lexeme_id, l.source_id, l.source_ref FROM sentence_token t
       LEFT JOIN lexeme l ON l.id = t.lexeme_id WHERE t.sentence_id = ANY($1::int[]) ORDER BY t.sentence_id, t.position`,
      sentenceIds,
    ),
    translations(ctx, sentenceIds),
    uses
      ? ctx.all(
          `WITH uses AS MATERIALIZED (${sentenceWordLinks}), words AS (
             SELECT l.lexeme_id, r.rating, ${partsOfSpeech(leadSense("l.lexeme_id"))} AS pos
             FROM (SELECT DISTINCT lexeme_id FROM uses) l LEFT JOIN lexeme_rating r ON r.lexeme_id = l.lexeme_id
           )
           SELECT u.*, w.rating, coalesce(${partsOfSpeech("u.sense_id")}, w.pos) AS pos
           FROM uses u JOIN words w USING (lexeme_id) ORDER BY u.sentence_id, u.position, u.length DESC`,
          sentenceIds,
        )
      : [],
    uses ? ctx.all(sentenceGrammarLinks, sentenceIds) : [],
    // The recordings that speak each, a person's before a model's.
    ctx.all(
      `SELECT l.sentence_id, m.sha256, m.file_url, m.mime, m.duration_ms, m.peaks, m.id AS media_id, m.source_id, m.url AS page, m.author, m.author_url, m.title, m.changed, m.license, m.license_url,
         src.kind, p.model_name, p.parameters->>'voice' AS voice FROM sentence_media l
       JOIN media m ON m.id = l.media_id JOIN source src ON src.id = m.source_id LEFT JOIN producer p ON p.source_id = m.source_id
       WHERE l.role = 'speech' AND l.sentence_id = ANY($1::int[]) ORDER BY l.sentence_id, src.kind = 'model', m.id`,
      sentenceIds,
    ),
    sentenceLabels(ctx, sentenceIds),
  ]);
  const byId = new Map(rows.map((r) => [Number(r.id), r]));
  // Each token's furigana as the sentence shows it, from every token of the sentence.
  const shown = await readTokens(ctx, tokens.map(shownToken), true);
  const shownAt = new Map(tokens.map((t, i) => [`${Number(t.sentence_id)}:${Number(t.position)}`, shown[i]]));
  const tokensOf = groupBy(tokens, "sentence_id");
  const wordsOf = groupBy(words, "sentence_id");
  const matchesOf = groupBy(matches, "sentence_id");
  const speechOf = groupBy(speech, "sentence_id");
  return sentenceIds.map((id) => {
    const row = byId.get(id)!;
    const spoken = (speechOf.get(id) ?? []).flatMap((m): SentenceSpeech[] => {
      const url = mediaUrl(m);
      if (!url) return [];
      const variants = slowUrls(m, url);
      return [{
        url,
        ...(variants ? { slowUrls: variants } : {}),
        mime: str(m.mime),
        ...(m.duration_ms == null ? {} : { durationMs: Number(m.duration_ms) }),
        ...(Array.isArray(m.peaks) ? { peaks: m.peaks.map(Number) } : {}),
        sourceId: str(m.source_id),
        mediaId: Number(m.media_id),
        page: str(m.page),
        ...(m.author == null ? {} : { author: str(m.author) }),
        ...(m.author_url == null ? {} : { authorUrl: str(m.author_url) }),
        ...(m.title == null ? {} : { title: str(m.title) }),
        ...(m.changed == null ? {} : { changed: str(m.changed) }),
        license: str(m.license),
        licenseUrl: str(m.license_url),
        // A model spoke it: the page marks it with the icon a model's translation carries.
        ...(m.kind === "model" ? { machine: str(m.model_name ?? m.source_id), ...(m.voice == null ? {} : { voice: str(m.voice) }) } : {}),
      }];
    });
    const labelled = labels.get(id);
    const grammar = pointUses(matchesOf.get(id) ?? [], "grammar_point_id");
    const marked = new Set(grammar.flatMap(({ row, positions }) =>
      markedPoints?.has(Number(row.grammar_point_id)) ? positions : [],
    ));
    const sentenceTokens = tokensOf.get(id) ?? [];
    const wordRuns = wordUses(wordsOf.get(id) ?? []);
    for (const { lexemeId, runs } of wordRuns) {
      for (const { position, length } of runs) {
        if (length === 1) continue;
        for (let index = position; index < position + length; index++) {
          const token = sentenceTokens[index];
          if (token && marks(id, Number(token.position), lexemeId, str(token.surface))) marked.add(index);
        }
      }
    }
    const sentence: EntrySentence = {
      ...rowSentence(row),
      ...(labelled ? { labels: labelled.labels } : {}),
      ...(spoken.length ? { speech: spoken } : {}),
      tokens: sentenceTokens.map((t, index) => {
        const reading = shownAt.get(`${id}:${Number(t.position)}`);
        const token = { text: str(t.surface), ...(reading === undefined ? {} : { reading }), ...(t.pos == null ? {} : { pos: str(t.pos) }) };
        if (marked.has(index) || marks(id, Number(t.position), t.lexeme_id == null ? undefined : Number(t.lexeme_id), token.text)) return { ...token, marked: true };
        if (t.lexeme_id == null) return token;
        return { ...token, entry: { sourceId: str(t.source_id), ref: str(t.source_ref) } };
      }),
      translations: translated.get(id) ?? [],
      ...(row.rating == null ? {} : { rating: Math.round(Number(row.rating)), level: Number(row.level) }),
      ...(uses
        ? {
            words: wordRuns.map(({ row: w, positions, runs }) => ({
              pos: ((w.pos as string[] | null) ?? []).map(str),
              rating: w.rating == null ? wordRating(undefined) : Math.round(Number(w.rating)),
              positions,
              runs,
            })),
            grammar: grammar.map(({ positions }) => ({ positions })),
          }
        : {}),
    };
    if (labelled) ctx.labelSources.set(labelled.labels, labelled.sources);
    return sentence;
  });
}

// Each sentence's translations, by the sentence's ID: the one a model chose as the best first, then English before
// other languages, then a person's before a model's, then by row ID. A list shows the first
// (`listedTranslation`). `listedTranslations` in `packages/db/src/finish.ts` orders them the same way. A hidden
// sentence is no translation: an English sentence's page doesn't show the hidden Japanese it translates.
export async function translations(ctx: QueryContext, sentenceIds: number[]): Promise<Map<number, Sentence[]>> {
  const rows = await ctx.all(
    `SELECT t.sentence_id AS of_sentence, s.*, src.kind, p.model_name FROM translation t JOIN sentence s ON s.id = t.translation_id
     JOIN source src ON src.id = s.source_id LEFT JOIN producer p ON p.source_id = s.source_id
     LEFT JOIN translation_choice c ON c.sentence_id = t.sentence_id AND c.translation_id = t.translation_id
     WHERE t.sentence_id = ANY($1::int[]) AND NOT EXISTS (SELECT 1 FROM sentence_hidden h WHERE h.sentence_id = s.id)
     ORDER BY t.sentence_id, c.translation_id IS NULL, s.language <> 'en', src.kind = 'model', s.id`,
    sentenceIds,
  );
  return new Map([...groupBy(rows, "of_sentence")].map(([id, group]) => [id, group.map((t) => rowSentence(t))]));
}

/**
 * One sentence by its source and the source's ID for it, or undefined: its tokens with their readings and links,
 * the words they spell, the grammar points matched in it, its kanji, its translations, its rating and, unless
 * `withList` is false, its list (`#sentenceList`), one page as `request` filters it.
 */
export async function readSentence(ctx: QueryContext, sourceId: string, ref: string, request: ListRequest = {}, withList = true): Promise<SentenceDetail | undefined> {
  const [row] = await ctx.all(
    // A hidden sentence (`sentence_hidden`) has no page.
    "SELECT id, language, text FROM sentence s WHERE source_id = $1 AND source_ref = $2 AND NOT EXISTS (SELECT 1 FROM sentence_hidden h WHERE h.sentence_id = s.id)",
    sourceId.replaceAll("\0", ""),
    ref.replaceAll("\0", ""),
  );
  if (!row) return undefined;
  const id = Number(row.id);
  const language = str(row.language);
  const kanji = [...new Set([...str(row.text)].filter((c) => /[\p{Script=Han}]/u.test(c)))];
  // The sentences like it are read while the rest of the page is: the list waits on them last (`#sentenceList`).
  const ownMatches = ctx.all(sentenceGrammarLinks, [id]);
  const nearby = withList ? similar(ctx, id, language, str(row.text), ownMatches) : undefined;
  // A page that fails before its list reads them leaves them unread, and no rejection unhandled.
  nearby?.catch(() => {});
  const [[linked], links, matches, summaries, rating, characters, characterSources, creditedModels, inflected, mediaRows] = await Promise.all([
    linkedSentences(ctx, [id], () => false, false),
    wordLinks(ctx, { sentence: id }),
    ownMatches,
    grammarSummaries(ctx),
    ctx.all("SELECT rating, rank, level FROM sentence_rating WHERE sentence_id = $1", id),
    entryCharacters(ctx, kanji, language),
    ctx.all(
      "SELECT DISTINCT m.source_id FROM character_meaning m JOIN character c ON c.codepoint = m.codepoint WHERE c.text = ANY($1::text[]) AND m.language = $2",
      kanji,
      language,
    ),
    modelSources(ctx, [id]),
    ctx.all(
      `SELECT token_index AS position, inflection_class, inflection_form FROM (${orderedSentenceTokens}) t WHERE inflection_form IS NOT NULL`,
      [id],
    ),
    ctx.all(
      `SELECT m.*, l.source_id AS linked_by FROM sentence_media l JOIN media m ON m.id = l.media_id
       WHERE l.sentence_id = $1 AND l.role = 'caption' AND m.kind = 'image' AND m.file_url ~ '^https?://' ORDER BY m.id`,
      id,
    ),
  ]);
  if (!linked) return undefined;
  const pictures = mediaRows.flatMap((m): SentencePicture[] => {
    const url = mediaUrl(m);
    if (url === undefined) return [];
    return [
      {
        url,
        mime: str(m.mime),
        ...(m.width == null ? {} : { width: Number(m.width) }),
        ...(m.height == null ? {} : { height: Number(m.height) }),
        sourceId: str(m.source_id),
        mediaId: Number(m.id),
        page: str(m.url),
        ...(m.author == null ? {} : { author: str(m.author) }),
        ...(m.author_url == null ? {} : { authorUrl: str(m.author_url) }),
        ...(m.title == null ? {} : { title: str(m.title) }),
        ...(m.changed == null ? {} : { changed: str(m.changed) }),
        license: str(m.license),
        licenseUrl: str(m.license_url),
      },
    ];
  });

  const { tokens, words } = await wordOutline(ctx, language, linked.tokens, links, inflected);
  const grammar = pointUses(matches, "grammar_point_id").flatMap(({ row, positions }): SentenceGrammar[] => {
    const point = summaries.get(Number(row.grammar_point_id));
    if (!point) return [];
    const { slug, pattern, summary, rating } = listedPoint(point, true);
    return [{ slug, pattern, positions, ...(summary === undefined ? {} : { summary }), ...(rating === undefined ? {} : { rating }) }];
  });
  const listSources: string[] = [];
  const pointIds = [...new Set(matches.map((m) => Number(m.grammar_point_id)))];
  const list = nearby && (await sentenceRelatedList(ctx, { words, characters, links, matches, similar: nearby }, request, listSources));

  const [rated] = rating;
  const ratings = rated ? await ratedSentences(ctx, language) : undefined;
  const total = ratings?.total ?? 0;
  const sentenceSource = linked.sourceId;
  const others = [
    ...words.map((w) => w.sourceId),
    ...pointIds.flatMap((id) => summaries.get(id)?.sourceIds ?? []),
    ...characterSources.map((c) => str(c.source_id)),
    ...sentenceSources(ctx, linked),
    ...mediaRows.flatMap((m) => [str(m.source_id), str(m.linked_by)]),
    ...creditedModels,
    ...listSources,
  ].filter((s) => s !== sentenceSource);
  return {
    ...linked,
    ...(pictures.length ? { pictures } : {}),
    tokens,
    words,
    grammar,
    characters,
    ...(rated
      ? {
          difficulty: {
            value: Math.round(Number(rated.rating)),
            level: Number(rated.level) as Level,
            rank: Number(rated.rank),
            total,
            harderThan: total > 0 ? (Number(rated.rank) - 1) / total : 0,
            ...(ratings && total > 0 ? { distribution: ratings.distribution } : {}),
          },
        }
      : {}),
    ...(list ? { list } : {}),
    sources: [...selectSources(ctx, [sentenceSource]), ...selectSources(ctx, [...new Set(others)])],
  };
}

/** The lexemes linked by the sentence's tokens, with provenance and rating. */
async function wordLinks(ctx: QueryContext, { sentence }: { sentence: number }): Promise<Row[]> {
  return ctx.all(
    `SELECT t.*, l.source_id, l.source_ref, r.rating, src.kind AS sense_by
     FROM (${sentenceWordLinks}) t JOIN lexeme l ON l.id = t.lexeme_id
     LEFT JOIN lexeme_rating r ON r.lexeme_id = l.id
     LEFT JOIN source src ON src.id = t.sense_source ORDER BY t.position, t.length DESC`,
    [sentence],
  );
}

/** A sentence's or written form's tokens, lexeme links and inflections. */
export async function wordOutline(ctx: QueryContext,
  language: string,
  linkedTokens: SentenceToken[],
  useRows: Row[],
  inflected: Row[],
): Promise<{ tokens: SentenceToken[]; words: SentenceWord[] }> {
  const uses = wordUses(useRows);
  const lexemeIds = [...new Set(uses.map((u) => u.lexemeId))];
  const [headwords, senseRows] = await Promise.all([
    readHeadwords(ctx, lexemeIds),
    lexemeIds.length === 0 ? [] : ctx.all(
      `WITH lead AS MATERIALIZED (SELECT ids.value AS lexeme_id, ${leadSense("ids.value")} AS id FROM unnest($1::int[]) AS ids(value))
       SELECT s.lexeme_id, s.id, ${firstSenseGloss("s.id")} AS gloss, ${partsOfSpeech("s.id")} AS pos, ${senseNotes("s")} AS notes, s.id = lead.id AS lead
       FROM sense s JOIN lead ON lead.lexeme_id = s.lexeme_id WHERE s.lexeme_id = ANY($1::int[]) ORDER BY s.lexeme_id, s.position, s.id`,
      lexemeIds,
    ),
  ]);
  const sensesOf = groupBy(senseRows, "lexeme_id");
  const words = uses.map(({ lexemeId, row: w, positions, runs }): SentenceWord => {
    const headword = headwords.get(lexemeId) ?? { text: "" };
    const senses = sensesOf.get(lexemeId) ?? [];
    const index = w.sense_id == null ? -1 : senses.findIndex((s) => Number(s.id) === Number(w.sense_id));
    const sense = index >= 0 ? senses[index] : senses.length === 1 ? senses[0] : undefined;
    return {
      sourceId: str(w.source_id),
      ref: str(w.source_ref),
      headword: headword.text,
      ...(headword.reading === undefined ? {} : { reading: headword.reading }),
      ...(sense?.gloss == null ? {} : { gloss: str(sense.gloss) }),
      ...(((sense?.notes ?? []) as unknown[]).length > 0 ? { notes: (sense!.notes as unknown[]).map(str) } : {}),
      pos: ((((sense ?? senses.find((s) => s.lead))?.pos) as string[] | null | undefined) ?? []).map(str),
      senses: senses.length,
      ...(index >= 0 ? { sense: { index, by: w.sense_by === "model" ? "model" : "rule" } } : {}),
      ...(sense ? {} : { glosses: senses.flatMap((s) => (s.gloss == null ? [] : [str(s.gloss)])) }),
      rating: w.rating == null ? wordRating(undefined) : Math.round(Number(w.rating)),
      positions,
      runs,
    };
  });

  // A token whose text isn't its word's dictionary form says which form of the word it is: に, だ's continuative form.
  const forms = new Map(inflected.map((r) => [Number(r.position), str(r.inflection_form)]));
  const classes = new Map(inflected.map((r) => [Number(r.position), r.inflection_class == null ? undefined : str(r.inflection_class)]));
  const single = new Map(words.flatMap((w) => w.runs.filter((r) => r.length === 1).map((r): [number, SentenceWord] => [r.position, w])));
  const tokens = linkedTokens.map((token, position): SentenceToken => {
    const word = single.get(position);
    if (language !== "ja" || !word || token.text === word.headword || token.text === word.reading) return token;
    const next = linkedTokens[position + 1];
    const nextWord = single.get(position + 1);
    const causative = shortCausative(token, classes.get(position), word);
    const named = inflection(forms.get(position), next && nextWord ? { text: next.text, pos: nextWord.pos } : undefined, causative);
    return named ? { ...token, inflection: { word: word.headword, ...named } } : token;
  });

  return { tokens, words };
}

// How many sentences of a language have a rating, and their curve: how many are about as hard as the sentence at each
// hundredth of them, from the easiest up. Postgres counts the sentences at each whole rating, so no request reads every one.
export const ratedSentences = readerMemo((ctx: QueryContext) => memoBy(async (language: string): Promise<{ total: number; distribution: Distribution }> => {
  const rows = await ctx.all(
    `SELECT floor(r.rating::double precision + 0.5) AS rating, r.level, count(*) AS n FROM sentence_rating r JOIN sentence s ON s.id = r.sentence_id
     WHERE s.language = $1 GROUP BY 1, 2 ORDER BY 1, 2`,
    language,
  );
  // A sentence's level is the dataset's (`sentence_rating.level`), cut at its language's cuts (`sentence_level`).
  const counts: (readonly [number, number])[] = [];
  for (const row of rows) {
    const rating = Number(row.rating);
    if (counts.at(-1)?.[0] === rating) counts[counts.length - 1] = [rating, counts.at(-1)![1] + Number(row.n)];
    else counts.push([rating, Number(row.n)]);
  }
  const atLevel = (level: number) => rows.reduce((sum, row) => sum + (Number(row.level) === level ? Number(row.n) : 0), 0);
  return { total: counts.reduce((sum, [, n]) => sum + n, 0), distribution: { density: crowding(counts), levels: levelStarts(atLevel) } };
}));

export function rowSentence(r: Row): Sentence {
  return {
    sourceId: str(r.source_id),
    ref: str(r.source_ref),
    language: str(r.language),
    text: str(r.text),
    ...(r.author == null ? {} : { author: str(r.author) }),
    license: str(r.license),
    // A model made it: a translation of a sentence no person translated.
    ...(r.kind === "model" ? { machine: str(r.model_name ?? r.source_id) } : {}),
  };
}
