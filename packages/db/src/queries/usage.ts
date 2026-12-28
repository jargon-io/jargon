import type { QueryContext, Row } from "./context.ts";
import { groupBy, str } from "./shared.ts";
import type { EntrySentence, UsageLabels, VarietyLabel } from "./types.ts";

// Usage labels in display order.
export const usageScales = {
  register: ["formal", "informal", "slang", "vulgar"],
  currency: ["new", "dated", "archaic", "obsolete"],
  attitude: ["derogatory", "offensive", "humorous", "euphemistic"],
} as const;

export type UsageAxis = keyof typeof usageScales;

export const usageAxes = Object.keys(usageScales) as UsageAxis[];

/** A sense's labels from its rows of `#senseLabels`: each variety once in its tags' order, each axis in its scale's. */
export function usageLabels(rows: Row[]): UsageLabels {
  const varieties = new Map<string, VarietyLabel>();
  for (const r of rows) if (r.code != null) varieties.set(str(r.code), { code: str(r.code), name: str(r.name), kind: str(r.kind) === "group" ? "group" : "place" });
  const labels: UsageLabels = varieties.size > 0 ? { varieties: [...varieties.values()] } : {};
  for (const axis of usageAxes) {
    const values = usageScales[axis].filter((v) => rows.some((r) => r[axis] === v));
    if (values.length > 0) labels[axis] = values;
  }
  return labels;
}

/** The labels every one of `senses` has: a word's, from its senses'. None for a word with no senses. */
export function sharedLabels(senses: UsageLabels[]): UsageLabels {
  const [first, ...rest] = senses;
  if (!first) return {};
  const labels: UsageLabels = {};
  const varieties = (first.varieties ?? []).filter((v) => rest.every((s) => s.varieties?.some((o) => o.code === v.code)));
  if (varieties.length > 0) labels.varieties = varieties;
  for (const axis of usageAxes) {
    const values = (first[axis] ?? []).filter((v) => rest.every((s) => s[axis]?.includes(v)));
    if (values.length > 0) labels[axis] = values;
  }
  return labels;
}

export const hasLabels = (labels: UsageLabels) => Object.keys(labels).length > 0;

// A sense's tag, `st`, through `tag_usage` to what it says, a variety only of the language of the word or entry, `o`.
export const labelJoins = `JOIN tag_usage u ON u.tag_source_id = st.source_id AND u.tag = st.tag
  LEFT JOIN variety v ON v.id = u.variety_id AND v.language = o.language
  LEFT JOIN variety_name n ON n.variety_id = v.id AND n.language = 'en'`;

export const labelColumns = "v.code, coalesce(n.name, v.code) AS name, v.kind, u.register, u.currency, u.attitude, u.source_id AS mapping_source, v.source_id AS variety_source, n.source_id AS name_source";

export const labelled = "(v.id IS NOT NULL OR u.register IS NOT NULL OR u.currency IS NOT NULL OR u.attitude IS NOT NULL)";
// A tag by its source and code, as `labelled` marks it.
export const tagKey = (source: unknown, code: unknown) => `${str(source)}:${str(code)}`;

/** The sources of the tag mappings and variety names behind the labels shown. */
export function labelSources(ctx: QueryContext, labels: (UsageLabels | undefined)[]): string[] {
  return labels.flatMap((label) => label ? ctx.labelSources.get(label) ?? [] : []);
}

function creditLabels(ctx: QueryContext, rows: Row[], labels: UsageLabels): string[] {
  const sources = new Set<string>();
  for (const row of rows) {
    const variety = labels.varieties?.some((label) => label.code === row.code);
    const mapped = usageAxes.some((axis) => labels[axis]?.some((value) => value === row[axis]));
    if ((variety || mapped) && row.mapping_source != null) sources.add(str(row.mapping_source));
    if (variety && row.variety_source != null) sources.add(str(row.variety_source));
    if (variety && row.name_source != null) sources.add(str(row.name_source));
  }
  const credited = [...sources];
  ctx.labelSources.set(labels, credited);
  return credited;
}

/** What a page that shows a listed sentence credits: its source, its translations' and its labels'. */
export function sentenceSources(ctx: QueryContext, sentence: EntrySentence): string[] {
  return [sentence.sourceId, ...sentence.translations.map((t) => t.sourceId), ...(sentence.labels ? (ctx.labelSources.get(sentence.labels) ?? []) : [])];
}

/**
 * Each sentence's labels by its ID, from the tags a source put on it (`sentence_tag`) through `tag_usage`, as a
 * sense's are, and the sources a page that shows them credits. A variety of another language than the sentence's
 * names nothing of it. A sentence no tag labels has none.
 */
export async function sentenceLabels(ctx: QueryContext, sentenceIds: number[]): Promise<Map<number, { labels: UsageLabels; sources: string[] }>> {
  if (sentenceIds.length === 0) return new Map();
  const rows = await ctx.all(
    `SELECT st.sentence_id AS of, st.source_id, st.tag, ${labelColumns}
     FROM sentence_tag st JOIN sentence o ON o.id = st.sentence_id ${labelJoins}
     WHERE st.sentence_id = ANY($1::int[]) AND ${labelled}
     ORDER BY st.tag, u.id`,
    sentenceIds,
  );
  return new Map(
    [...groupBy(rows, "of")].map(([id, sentenceRows]) => {
      const labels = usageLabels(sentenceRows);
      return [id, { labels, sources: [...new Set(sentenceRows.map((r) => str(r.source_id))), ...creditLabels(ctx, sentenceRows, labels)] }];
    }),
  );
}

/**
 * Each sense's labels by its ID, from its tags through `tag_usage`, and the tags that say them: a lexeme's senses
 * and `sense_tag`, or an entry's and `entry_sense_tag`. A variety of another language than the word's names
 * nothing of it. A sense no tag labels has none.
 */
export async function senseLabels(ctx: QueryContext, of: "sense" | "entry_sense", senseIds: number[]): Promise<Map<number, { labels: UsageLabels; tags: Set<string> }>> {
  if (senseIds.length === 0) return new Map();
  const owner = of === "sense"
    ? "JOIN sense s ON s.id = st.sense_id JOIN lexeme o ON o.id = s.lexeme_id"
    : "JOIN entry_sense s ON s.id = st.entry_sense_id JOIN entry o ON o.id = s.entry_id";
  const rows = await ctx.all(
    `SELECT st.${of}_id AS of, st.source_id, st.tag, ${labelColumns}
     FROM ${of}_tag st ${owner} ${labelJoins}
     WHERE st.${of}_id = ANY($1::int[]) AND ${labelled}
     ORDER BY st.ord, u.id`,
    senseIds,
  );
  return new Map([...groupBy(rows, "of")].map(([id, senseRows]) => {
    const labels = usageLabels(senseRows);
    creditLabels(ctx, senseRows, labels);
    return [id, { labels, tags: new Set(senseRows.map((r) => tagKey(r.source_id, r.tag))) }];
  }));
}

/** Each word's labels by its lexeme's ID: those every one of its senses has. A word with none isn't in the map. */
export async function wordLabels(ctx: QueryContext, lexemeIds: number[]): Promise<Map<number, UsageLabels>> {
  if (lexemeIds.length === 0) return new Map();
  // Every sense of each word, with a row for each label it has, and one with none for a sense with no label.
  const rows = await ctx.all(
    `SELECT s.lexeme_id, s.id AS of, l.code, l.name, l.kind, l.register, l.currency, l.attitude, l.mapping_source, l.variety_source, l.name_source
     FROM sense s LEFT JOIN LATERAL (
       SELECT st.ord, u.id, ${labelColumns} FROM sense_tag st JOIN lexeme o ON o.id = s.lexeme_id ${labelJoins}
       WHERE st.sense_id = s.id AND ${labelled}
     ) l ON true
     WHERE s.lexeme_id = ANY($1::int[]) ORDER BY s.lexeme_id, s.position, s.id, l.ord, l.id`,
    lexemeIds,
  );
  const words = new Map<number, UsageLabels>();
  for (const [lexemeId, senseRows] of groupBy(rows, "lexeme_id")) {
    const shared = sharedLabels([...groupBy(senseRows, "of").values()].map((r) => usageLabels(r)));
    if (hasLabels(shared)) {
      creditLabels(ctx, senseRows, shared);
      words.set(lexemeId, shared);
    }
  }
  return words;
}
