import type { Sql } from "postgres";
import type { QueryContext } from "./context.ts";
import type { ModelList, ProducerExample, Source, SourceKind, SourceList } from "./types.ts";

export async function readSources(sql: Sql): Promise<Source[]> {
  const rows = await sql`
    SELECT s.*, coalesce(c.name, s.corpus) AS corpus_name, p.source_id AS produced, p.model, p.model_name, p.model_version, p.provider,
      p.method, p.method_version, p.ran_at, p.given, p.prompt, p.parameters, p.output_schema,
      p.task, p.reader_language, p.harness
    FROM source s LEFT JOIN producer p ON p.source_id = s.id LEFT JOIN source c ON c.id = s.corpus ORDER BY s.id`;
  return rows.map((r): Source => ({
    id: String(r.id),
    name: String(r.name),
    version: String(r.version),
    url: String(r.url),
    license: String(r.license),
    licenseUrl: String(r.license_url),
    attribution: String(r.attribution),
    kind: r.kind as SourceKind,
    ...(r.language == null ? {} : { language: String(r.language) }),
    ...(r.corpus == null ? {} : { corpus: { id: String(r.corpus), name: String(r.corpus_name) } }),
    ...(r.produced == null ? {} : {
      producer: {
        task: String(r.task),
        ...(r.reader_language == null ? {} : { readerLanguage: String(r.reader_language) }),
        method: String(r.method),
        methodVersion: String(r.method_version),
        given: String(r.given),
        ...(r.model == null ? {} : { model: String(r.model) }),
        ...(r.model_name == null ? {} : { modelName: String(r.model_name) }),
        ...(r.model_version == null ? {} : { modelVersion: String(r.model_version) }),
        ...(r.provider == null ? {} : { provider: String(r.provider) }),
        ...(r.harness == null ? {} : { harness: String(r.harness) }),
        ...(r.ran_at == null ? {} : { ranAt: String(r.ran_at) }),
        ...(r.prompt == null ? {} : { prompt: String(r.prompt) }),
        ...(r.parameters == null ? {} : { parameters: r.parameters as Record<string, unknown> }),
        ...(r.output_schema == null ? {} : { outputSchema: r.output_schema as Record<string, unknown> }),
      },
    }),
  }));
}

/** A model's kept exchanges, in order. They are long, so no list of sources holds them. */
export async function readExamples(ctx: QueryContext, sourceId: string): Promise<ProducerExample[]> {
  const rows = await ctx.sql<{ messages: ProducerExample["messages"]; captured_at: string; subject: ProducerExample["subject"] | null }[]>`
    SELECT messages, captured_at, subject FROM producer_example WHERE source_id = ${sourceId} ORDER BY position`;
  return rows.map(({ messages, captured_at, subject }) => ({ messages, capturedAt: captured_at, ...(subject && { subject }) }));
}

export function selectSources(ctx: QueryContext, ids?: string[]): Source[] {
  const selected = ids && new Set(ids);
  return ctx.sources.filter((source) => selected === undefined || selected.has(source.id));
}

type LanguageCounts = Map<string, { language: string; count: number }[]>;

// The count reads every sentence. A dataset doesn't change once it's loaded, so one count serves all its pages.
const languageCounts = new WeakMap<QueryContext, Promise<LanguageCounts>>();

async function countLanguages(ctx: QueryContext): Promise<LanguageCounts> {
  const rows = await ctx.sql<{ source_id: string; language: string; count: number }[]>`
    SELECT source_id, language, count(*)::int AS count FROM sentence GROUP BY source_id, language ORDER BY source_id, count DESC, language`;
  const counts: LanguageCounts = new Map();
  for (const { source_id, language, count } of rows) counts.set(source_id, [...(counts.get(source_id) ?? []), { language, count }]);
  return counts;
}

function readLanguages(ctx: QueryContext): Promise<LanguageCounts> {
  const known = languageCounts.get(ctx);
  if (known) return known;
  const read = countLanguages(ctx);
  languageCounts.set(ctx, read);
  read.catch(() => languageCounts.delete(ctx));
  return read;
}

export async function readSourceList(ctx: QueryContext): Promise<SourceList> {
  const counts = new Map<string, { table: string; rows: number }[]>();
  const rows = await ctx.sql<{ source_id: string; table_name: string; rows: number }[]>`
    SELECT source_id, table_name, rows FROM source_row_count ORDER BY source_id, rows DESC, table_name`;
  for (const row of rows) {
    const sourceCounts = counts.get(row.source_id);
    const count = { table: row.table_name, rows: row.rows };
    if (sourceCounts) sourceCounts.push(count);
    else counts.set(row.source_id, [count]);
  }
  const languages = await readLanguages(ctx);
  return { sources: ctx.sources.map((source) => {
    const sentences = languages.get(source.id);
    return { ...source, rows: counts.get(source.id) ?? [], ...(sentences && { sentences }) };
  }) };
}

export async function readModelList(ctx: QueryContext): Promise<ModelList> {
  const { sources } = await readSourceList(ctx);
  return { models: sources.filter((source) => source.kind === "model") };
}
