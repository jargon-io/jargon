import type { Sql } from "postgres";
import type { Source, UsageLabels } from "./types.ts";

export interface SemanticIndex {
  model: string;
  dimensions: number;
  queryPrefix: string;
  sourceId: string;
}

export type Row = Record<string, unknown>;
type Param = null | string | number | boolean | number[] | string[];

export class QueryContext {
  readonly sql: Sql;
  readonly sources: Source[];
  readonly semanticIndex: SemanticIndex | undefined;
  readonly labelSources = new WeakMap<UsageLabels, string[]>();

  constructor(sql: Sql, sources: Source[], semanticIndex: SemanticIndex | undefined) {
    this.sql = sql;
    this.sources = sources;
    this.semanticIndex = semanticIndex;
  }

  async all(query: string, ...params: Param[]): Promise<Row[]> {
    return await this.sql.unsafe(query, params, { prepare: true });
  }

  batches(query: string, ...params: Param[]): AsyncIterable<Row[]> {
    return this.sql.unsafe(query, params, { prepare: true }).cursor(5000);
  }
}

export async function* mapBatches<T>(batches: AsyncIterable<Row[]>, read: (row: Row) => T): AsyncGenerator<T[]> {
  for await (const batch of batches) yield batch.map(read);
}
