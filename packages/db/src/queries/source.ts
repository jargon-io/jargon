import type { Sql } from "postgres";
import type { QueryContext } from "./context.ts";
import type { ModelList, Source, SourceKind, SourceList } from "./types.ts";

export async function readSources(sql: Sql): Promise<Source[]> {
  const rows = await sql`
    SELECT s.*, p.source_id AS produced, p.model, p.model_name, p.model_version, p.provider,
      p.method, p.method_version, p.ran_at, p.given, p.prompt, p.parameters, p.output_schema
    FROM source s LEFT JOIN producer p ON p.source_id = s.id ORDER BY s.id`;
  return rows.map((r): Source => ({
    id: String(r.id),
    name: String(r.name),
    version: String(r.version),
    url: String(r.url),
    license: String(r.license),
    licenseUrl: String(r.license_url),
    attribution: String(r.attribution),
    kind: r.kind as SourceKind,
    ...(r.produced == null ? {} : {
      producer: {
        method: String(r.method),
        methodVersion: String(r.method_version),
        given: String(r.given),
        ...(r.model == null ? {} : { model: String(r.model) }),
        ...(r.model_name == null ? {} : { modelName: String(r.model_name) }),
        ...(r.model_version == null ? {} : { modelVersion: String(r.model_version) }),
        ...(r.provider == null ? {} : { provider: String(r.provider) }),
        ...(r.ran_at == null ? {} : { ranAt: String(r.ran_at) }),
        ...(r.prompt == null ? {} : { prompt: String(r.prompt) }),
        ...(r.parameters == null ? {} : { parameters: r.parameters as Record<string, unknown> }),
        ...(r.output_schema == null ? {} : { outputSchema: r.output_schema as Record<string, unknown> }),
      },
    }),
  }));
}

export function selectSources(ctx: QueryContext, ids?: string[]): Source[] {
  const selected = ids && new Set(ids);
  return ctx.sources.filter((source) => selected === undefined || selected.has(source.id));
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
  return { sources: ctx.sources.map((source) => ({ ...source, rows: counts.get(source.id) ?? [] })) };
}

export async function readModelList(ctx: QueryContext): Promise<ModelList> {
  const { sources } = await readSourceList(ctx);
  return { models: sources.filter((source) => source.kind === "model") };
}
