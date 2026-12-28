import { isDeepStrictEqual } from "node:util";
import type { QueryContext, Row } from "./context.ts";
import { grammarSummaries, listedPoint, pointUses } from "./grammar.ts";
import { wordOutline } from "./sentence.ts";
import { groupBy, kanaOnly, str } from "./shared.ts";
import type { EntryParts, EntryReading, SentenceGrammar, SentenceToken } from "./types.ts";

/** The split written forms of a word, with the senses and grammar used in each one. */
export async function readFormParts(ctx: QueryContext, id: number, language: string): Promise<{ forms: EntryParts[]; sources: string[] }> {
  const tokens = await ctx.all(
    `SELECT t.*, f.text, l.source_id AS word_source, l.source_ref AS word_ref
     FROM written_form f JOIN form_token t ON t.written_form_id = f.id
     LEFT JOIN form_part p ON (p.written_form_id, p.position, p.length) = (t.written_form_id, t.position, 1)
     LEFT JOIN lexeme l ON l.id = p.part_lexeme_id AND l.id <> f.lexeme_id
     WHERE f.lexeme_id = $1 ORDER BY f.position, f.id, t.position`,
    id,
  );
  if (tokens.length === 0) return { forms: [], sources: [] };
  const tokensOf = groupBy(tokens, "written_form_id");
  const ids = [...tokensOf.keys()];
  const [parts, matches] = await Promise.all([
    ctx.all(
      `SELECT p.written_form_id, p.position, p.length, p.source_id AS linker, p.part_lexeme_id AS lexeme_id,
         l.source_id, l.source_ref, r.rating, s.sense_id, s.source_id AS sense_source, src.kind AS sense_by
       FROM form_part p JOIN written_form f ON f.id = p.written_form_id
       LEFT JOIN lexeme l ON l.id = p.part_lexeme_id
       LEFT JOIN lexeme_rating r ON r.lexeme_id = l.id
       LEFT JOIN form_sense s ON (s.written_form_id, s.position, s.length) = (p.written_form_id, p.position, p.length)
       LEFT JOIN source src ON src.id = s.source_id
       WHERE p.written_form_id = ANY($1::int[]) AND p.part_lexeme_id IS DISTINCT FROM f.lexeme_id
       ORDER BY p.written_form_id, p.position, p.length DESC`,
      ids,
    ),
    ctx.all(
      `SELECT * FROM form_grammar_match WHERE written_form_id = ANY($1::int[])
       ORDER BY written_form_id, position, length DESC, grammar_point_id`,
      ids,
    ),
  ]);
  const summaries = matches.length === 0 ? undefined : await grammarSummaries(ctx);
  const linksOf = groupBy(parts.filter((p) => p.lexeme_id != null), "written_form_id");
  const matchesOf = groupBy(matches, "written_form_id");
  const forms = await Promise.all([...tokensOf].map(async ([formId, rows]): Promise<EntryParts> => {
    const tokens: SentenceToken[] = rows.map((r) => ({
      text: str(r.surface),
      ...(r.reading == null ? {} : { reading: str(r.reading) }),
      ...(r.pos == null ? {} : { pos: str(r.pos) }),
      ...(r.word_ref == null ? {} : { entry: { sourceId: str(r.word_source), ref: str(r.word_ref) } }),
    }));
    const outline = await wordOutline(ctx, language, tokens, linksOf.get(formId) ?? [], rows.filter((t) => t.inflection_form != null));
    const grammar = pointUses(matchesOf.get(formId) ?? [], "grammar_point_id").flatMap(({ row, positions }): SentenceGrammar[] => {
      const point = summaries?.get(Number(row.grammar_point_id));
      if (!point) return [];
      const { slug, pattern, summary, rating } = listedPoint(point, true);
      return [{ slug, pattern, positions, ...(summary === undefined ? {} : { summary }), ...(rating === undefined ? {} : { rating }) }];
    });
    return { text: str(rows[0]!.text), ...outline, grammar };
  }));
  const sources = [
    ...tokens.map((r) => str(r.source_id)),
    ...parts.flatMap((r) => [r.linker, r.source_id, r.sense_source].filter((id) => id != null).map(str)),
    ...matches.flatMap((r) => [str(r.source_id), ...(summaries?.get(Number(r.grammar_point_id))?.sourceIds ?? [])]),
  ];
  return { forms, sources };
}

/** Each word whose spelling contains a link to this word, once across all spellings and occurrences. */
export async function builtFrom(ctx: QueryContext, id: number): Promise<Row[]> {
  return ctx.all(
    `SELECT b.lexeme_id, b.source_ids, l.kind, r.rating,
       (SELECT text FROM reading WHERE lexeme_id = b.lexeme_id ORDER BY position, id LIMIT 1) AS reading
     FROM (
       SELECT f.lexeme_id, array_agg(DISTINCT p.source_id) AS source_ids
       FROM form_part p JOIN written_form f ON f.id = p.written_form_id
       WHERE p.part_lexeme_id = $1 AND f.lexeme_id <> $1 GROUP BY f.lexeme_id
     ) b JOIN lexeme l ON l.id = b.lexeme_id LEFT JOIN lexeme_rating r ON r.lexeme_id = b.lexeme_id
     ORDER BY r.rating NULLS LAST, b.lexeme_id`,
    id,
  );
}

/** Project a kana headword only when every spelling attested for that reading has the same outline. */
export function projectHeadwordParts(
  headword: string, forms: EntryParts[], readings: Pick<EntryReading, "text" | "system" | "forms">[],
): EntryParts | undefined {
  if (!kanaOnly.test(headword) || forms.some((form) => form.text === headword)) return undefined;
  const spellings = new Set(readings.filter((r) => r.system === "kana" && r.text === headword).flatMap((r) => r.forms));
  spellings.delete(headword);
  const candidates = forms.filter((form) => spellings.has(form.text));
  const first = candidates[0];
  if (!first || candidates.length !== spellings.size || (!first.words.length && !first.grammar.length)) return undefined;

  const segments = first.tokens.map((token) => token.reading ?? token.text);
  if (segments.some((segment) => !segment.length) || segments.join("") !== headword) return undefined;
  if (!candidates.every((form) =>
    isDeepStrictEqual(form.words, first.words) && isDeepStrictEqual(form.grammar, first.grammar)
    && form.tokens.length === segments.length && form.tokens.every((token, i) =>
      (token.reading ?? token.text) === segments[i] && isDeepStrictEqual(token.entry, first.tokens[i]!.entry)
    ))) return undefined;

  const tokens = first.tokens.map(({ entry, pos }, i): SentenceToken => {
    const inflection = (form: EntryParts) => {
      const value = form.tokens[i]!.inflection;
      if (value?.before === undefined) return value;
      const next = segments[i + 1];
      return next !== undefined && value.before === form.tokens[i + 1]?.text ? { ...value, before: next } : undefined;
    };
    const value = inflection(first);
    return {
      text: segments[i]!,
      ...(entry && { entry }),
      ...(pos !== undefined && candidates.every((form) => form.tokens[i]!.pos === pos) && { pos }),
      ...(value && candidates.every((form) => isDeepStrictEqual(inflection(form), value)) && { inflection: value }),
    };
  });
  return { ...first, text: headword, tokens };
}
