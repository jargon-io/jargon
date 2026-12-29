import type { QueryContext, Row } from "./context.ts";
import { grammarSummaries, listedPoint, pointUses } from "./grammar.ts";
import { wordOutline } from "./sentence.ts";
import { groupBy, str } from "./shared.ts";
import type { EntryParts, SentenceGrammar, SentenceToken } from "./types.ts";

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

const compoundLinks = (where: string) => `SELECT f.lexeme_id, array_agg(DISTINCT p.source_id) AS source_ids
  FROM form_part p JOIN written_form f ON f.id = p.written_form_id
  WHERE ${where} GROUP BY f.lexeme_id`;

/** Each word whose spelling contains a link to this word, once across all spellings and occurrences. */
export async function builtFrom(ctx: QueryContext, id: number): Promise<Row[]> {
  return ctx.all(
    `SELECT b.lexeme_id, b.source_ids, l.kind, r.rating,
       (SELECT text FROM reading WHERE lexeme_id = b.lexeme_id ORDER BY position, id LIMIT 1) AS reading
     FROM (${compoundLinks("p.part_lexeme_id = $1 AND f.lexeme_id <> $1")}) b
     JOIN lexeme l ON l.id = b.lexeme_id LEFT JOIN lexeme_rating r ON r.lexeme_id = b.lexeme_id
     ORDER BY r.rating NULLS LAST, b.lexeme_id`,
    id,
  );
}

/** The easiest compounds for each part, with link sources merged for compounds selected more than once. */
export async function builtFromParts(ctx: QueryContext, parts: number[], exclude: number[], limit: number): Promise<(Row & { source_ids: string[] })[]> {
  if (parts.length === 0) return [];
  const rows = await ctx.all(
    `SELECT b.*, l.kind
     FROM unnest($1::int[]) AS part(id) CROSS JOIN LATERAL (
       SELECT w.lexeme_id, w.source_ids, r.rating
       FROM (${compoundLinks("p.part_lexeme_id = part.id AND f.lexeme_id <> ALL($2::int[])")}) w
       LEFT JOIN lexeme_rating r ON r.lexeme_id = w.lexeme_id
       ORDER BY r.rating NULLS LAST, w.lexeme_id LIMIT $3::int
     ) b JOIN lexeme l ON l.id = b.lexeme_id ORDER BY b.rating NULLS LAST, b.lexeme_id`,
    parts, exclude, limit,
  );
  return [...groupBy(rows, "lexeme_id").values()].map((group) => ({
    ...group[0], source_ids: [...new Set(group.flatMap((row) => (row.source_ids as unknown[]).map(str)))],
  }));
}
