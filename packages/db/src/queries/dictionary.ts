import { connect } from "../dataset.ts";
import { datasetSchema } from "../finish.ts";
import { schemaVersion } from "../versions.ts";
import { readCharacter, readPartAudit, readPartIndex } from "./character.ts";
import type { SemanticIndex } from "./context.ts";
import { QueryContext } from "./context.ts";
import { frequencyStats } from "./frequency-stats.ts";
import { readGrammar, readGrammarPoint } from "./grammar.ts";
import { readHomePage, type HomeOptions } from "./home.ts";
import { readName } from "./name.ts";
import { recordingSentences } from "./recording.ts";
import type { ListRequest } from "./node-list.ts";
import { searchDataset } from "./search.ts";
import { searchRelated } from "./semantic-search.ts";
import { readSentence } from "./sentence.ts";
import { readExamples, readModelList, readSourceList, readSources, selectSources } from "./source.ts";
import type { NodeListFilter } from "./types.ts";
import { readEntry, readHeadwords } from "./word.ts";

export interface OpenOptions {
  /** The dataset ID. By default, open the newest compatible dataset. */
  dataset?: string;
  /** Maximum number of connections. Defaults to six. */
  connections?: number;
}

/** Queries for a published Postgres dataset. Every connection uses the same dataset schema. */
export class Dictionary {
  readonly dataset: string;
  private readonly context: QueryContext;

  private constructor(dataset: string, context: QueryContext) {
    this.dataset = dataset;
    this.context = context;
  }

  static async open(url: string, options: OpenOptions = {}): Promise<Dictionary> {
    const registry = connect(url);
    let dataset: string;
    try {
      const [exists] = await registry`SELECT to_regclass('public.jargon_dataset') AS name`;
      const [found] = exists?.name == null ? [] : options.dataset === undefined
        ? await registry<{ id: string; schema_version: string }[]>`
          SELECT id, schema_version FROM public.jargon_dataset WHERE schema_version = ${schemaVersion}
          ORDER BY seeded_at DESC, id LIMIT 1`
        : await registry<{ id: string; schema_version: string }[]>`
          SELECT id, schema_version FROM public.jargon_dataset WHERE id = ${options.dataset}`;
      if (!found) throw new Error(options.dataset === undefined
        ? `No dataset has schema version ${schemaVersion}`
        : `No dataset has ID ${options.dataset}`);
      if (found.schema_version !== schemaVersion) {
        throw new Error(`Dataset ${found.id} has schema version ${found.schema_version}. Expected ${schemaVersion}`);
      }
      dataset = found.id;
    } finally {
      await registry.end();
    }

    const sql = connect(url, { schema: datasetSchema(dataset), max: options.connections ?? 6 });
    try {
      const [sources, [index]] = await Promise.all([
        readSources(sql),
        sql<{ model: string; dimensions: number; query_prefix: string; source_id: string }[]>`
          SELECT model, dimensions, query_prefix, source_id FROM semantic_index`,
      ]);
      const semantic = index && {
        model: index.model, dimensions: index.dimensions, queryPrefix: index.query_prefix, sourceId: index.source_id,
      };
      return new Dictionary(dataset, new QueryContext(sql, sources, semantic));
    } catch (error) {
      await sql.end();
      throw error;
    }
  }

  get semanticIndex(): SemanticIndex | undefined {
    return this.context.semanticIndex;
  }

  close() {
    return this.context.sql.end();
  }

  word(sourceId: string, ref: string, request?: ListRequest) {
    return readEntry(this.context, sourceId, ref, request, "word");
  }

  name(sourceId: string, ref: string, request?: ListRequest) {
    return readName(this.context, sourceId, ref, request);
  }

  entry(sourceId: string, ref: string, request?: ListRequest) {
    return readEntry(this.context, sourceId, ref, request);
  }

  headwords(lexemeIds: number[]) {
    return readHeadwords(this.context, lexemeIds);
  }

  character(text: string, request?: ListRequest) {
    return readCharacter(this.context, text, request);
  }

  partIndex() {
    return readPartIndex(this.context);
  }

  partAudit() {
    return readPartAudit(this.context);
  }

  sentence(sourceId: string, ref: string, request?: ListRequest, withList?: boolean) {
    return readSentence(this.context, sourceId, ref, request, withList);
  }

  recordingSentences(sourceId: string, language: string) {
    return recordingSentences(this.context.sql, sourceId, language);
  }

  grammar(language: string) {
    return readGrammar(this.context, language);
  }

  grammarPoint(slug: string, request?: ListRequest) {
    return readGrammarPoint(this.context, slug, request);
  }

  source(id: string) {
    return selectSources(this.context, [id])[0];
  }

  sources(ids?: string[]) {
    return selectSources(this.context, ids);
  }

  sourceList() {
    return readSourceList(this.context);
  }

  /** The exchanges kept with a model, as sent and received. */
  examples(sourceId: string) {
    return readExamples(this.context, sourceId);
  }

  modelList() {
    return readModelList(this.context);
  }

  home(language: string, characterScheme: string, words?: number, options?: HomeOptions) {
    return readHomePage(this.context, language, characterScheme, words, options);
  }

  stats(language: string) {
    return frequencyStats(this.context, language);
  }

  search(query: string, page?: number, size?: number, vector?: Int8Array, wanted?: NodeListFilter, faceted?: boolean) {
    return searchDataset(this.context, query, page, size, vector, wanted, faceted);
  }

  /** Search by meaning. `limit` caps the number of lexemes. */
  related(query: string, vector: Int8Array, limit?: number) {
    return searchRelated(this.context, query, vector, limit);
  }
}
