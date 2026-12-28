import { pipeline } from "node:stream/promises";
import postgres, { type ISql, type Sql, type TransactionSql } from "postgres";
import { unloggedSchema } from "./schema.ts";

/** A connection to a dataset: a pool, a transaction or a reserved connection whose `search_path` starts at its schema. */
export type Db = ISql;

/** How `connect` opens a pool. */
export interface ConnectOptions {
  /** The schema its connections read and write first, before `public`. */
  schema?: string;
  max?: number;
}

/** A schema name that needs no quoting: `jargon_<id>` and the build's own. */
export function checkSchemaName(name: string): string {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(name)) throw new Error(`${JSON.stringify(name)} can't name a schema`);
  return name;
}

/** A pool on the database at `url`. `int8`, such as `count(*)`, comes back as a number. */
export function connect(url: string, options: ConnectOptions = {}): Sql {
  return postgres(url, {
    max: options.max ?? 1,
    // A connection lives as long as the pool: the build holds its lock on one for its whole run.
    max_lifetime: null,
    onnotice: () => {},
    types: { int8: { to: 20, from: [20], parse: (x: string) => Number(x), serialize: (x: unknown) => String(x) } },
    connection: options.schema ? { search_path: `${checkSchemaName(options.schema)}, public` } : {},
  });
}

/** Installs pgvector under a short lock shared by dataset creators. */
export async function ensureVector(sql: Sql): Promise<void> {
  await sql.begin("isolation level read committed", async (db) => {
    await db.unsafe("SET LOCAL client_min_messages = warning");
    await db`SELECT pg_advisory_xact_lock(hashtext('jargon_extension'))`;
    await db.unsafe("CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public");
    const [extension] = await db<{ ready: boolean }[]>`
      SELECT extnamespace = 'public'::regnamespace AND to_regtype('public.halfvec') IS NOT NULL AS ready
      FROM pg_extension WHERE extname = 'vector'`;
    if (!extension?.ready) throw new Error("Dataset loading requires pgvector 0.7 or newer in the public schema");
  });
}

/** Creates a fresh dataset on a transaction whose search path then starts at that schema. */
export async function createDatasetSchema(db: TransactionSql, name: string): Promise<void> {
  checkSchemaName(name);
  await db.unsafe("SET LOCAL client_min_messages = warning");
  await db.unsafe(`DROP SCHEMA IF EXISTS ${name} CASCADE`);
  await db.unsafe(`CREATE SCHEMA ${name}`);
  await db.unsafe(`SET LOCAL search_path TO ${name}, public`);
  await db.unsafe(unloggedSchema);
}

/** Analyze the dataset's own tables without rescanning other schemas. */
export async function analyzeDataset(db: TransactionSql): Promise<void> {
  const tables = await db<{ name: string }[]>`
    SELECT format('%I.%I', schemaname, tablename) AS name FROM pg_tables WHERE schemaname = current_schema()`;
  if (tables.length) await db.unsafe(`ANALYZE ${tables.map(({ name }) => name).join(", ")}`);
}

/** The writable columns in the order used by binary COPY files. */
export async function copyColumns(db: Db, table: string): Promise<{ name: string; sqlName: string; identity: boolean }[]> {
  return db<{ name: string; sqlName: string; identity: boolean }[]>`
    SELECT attname AS name, quote_ident(attname) AS "sqlName", attidentity <> '' AS identity FROM pg_attribute
    WHERE attrelid = ${table}::regclass AND attnum > 0 AND NOT attisdropped AND attgenerated = '' ORDER BY attnum`;
}

/**
 * Drops foreign keys, unique and check constraints, and secondary indexes from the dataset.
 * The returned function restores them after `COPY` so Postgres checks the complete tables in bulk.
 */
export async function deferConstraints(db: Db): Promise<() => Promise<void>> {
  const constraints = await db<{ name: string; table: string; type: string; def: string }[]>`
    SELECT c.conname AS name, c.conrelid::regclass::text AS table, c.contype AS type, pg_get_constraintdef(c.oid) AS def
    FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
    WHERE n.nspname = current_schema() AND c.contype IN ('f', 'u', 'c')
    ORDER BY c.conrelid, c.conname`;
  const indexes = await db<{ name: string; def: string }[]>`
    SELECT c.relname AS name, pg_get_indexdef(i.indexrelid) AS def
    FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = current_schema() AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = i.indexrelid)
    ORDER BY c.relname`;
  // A foreign key can depend on a unique constraint, so the keys go first and come back last.
  const rank = { u: 0, c: 1, f: 2 } as Record<string, number>;
  const ordered = constraints.sort((a, b) => rank[a.type]! - rank[b.type]!);
  for (const c of [...ordered].reverse()) await db.unsafe(`ALTER TABLE ${c.table} DROP CONSTRAINT ${c.name}`);
  for (const i of indexes) await db.unsafe(`DROP INDEX ${i.name}`);
  return async () => {
    for (const c of ordered) await db.unsafe(`ALTER TABLE ${c.table} ADD CONSTRAINT ${c.name} ${c.def}`);
    for (const i of indexes) await db.unsafe(i.def);
  };
}

// COPY's text format: a backslash, tab, newline or carriage return in a value is escaped, NULL is \N.
function field(value: unknown): string {
  if (value === null || value === undefined) return "\\N";
  if (typeof value === "boolean") return value ? "t" : "f";
  return String(value).replace(/[\\\t\n\r]/g, (c) => ({ "\\": "\\\\", "\t": "\\t", "\n": "\\n", "\r": "\\r" })[c]!);
}

/** Writes rows to `table` with `COPY`. Returns the count. */
export async function copy(db: Pick<ISql, "unsafe">, table: string, columns: readonly string[], rows: Iterable<readonly unknown[]>): Promise<number> {
  let count = 0;
  function* chunks() {
    let chunk = "";
    for (const row of rows) {
      chunk += row.map(field).join("\t") + "\n";
      count++;
      if (chunk.length > 1 << 20) {
        yield chunk;
        chunk = "";
      }
    }
    if (chunk) yield chunk;
  }
  const writable = await db.unsafe(`COPY ${table} (${columns.join(", ")}) FROM STDIN`).writable();
  await pipeline(chunks(), writable);
  return count;
}

/** The `source` row's columns, in the order every ingest gives them. */
export const sourceColumns = [
  "id",
  "name",
  "publisher",
  "version",
  "url",
  "distribution",
  "sha256",
  "license",
  "license_url",
  "attribution",
] as const;

/** What made a source's rows: a source that states them, a rule in this repo that derives them, or a model. */
export type SourceKind = "source" | "rule" | "model";

/** What a source covers. Both are stated, null included, so a pack can't leave one out by mistake. */
export interface SourceScope {
  /** The studied language its rows describe, as a BCP 47 tag. Null for several. */
  language: string | null;
  /** The corpus its rows belong to, by its source's ID. Null for none, or for work that covers every corpus. */
  corpus: string | null;
}

/** An exchange with a model, as sent and received. A cut is marked where it was made: `[… the prompt]`. */
export interface ProducerExample {
  messages: readonly { role: string; content: string }[];
  /** An ISO 8601 date or time. */
  capturedAt: string;
  /** The page of a record it made. */
  subject?: { kind: string; source: string; ref: string };
}

/** How a rule or a model made its source's rows: its `producer` row. */
export interface Producer {
  kind: Exclude<SourceKind, "source">;
  /** What was done, whatever did it, in lowercase words joined by hyphens: `word-senses`. The same in every language. */
  task: string;
  /** The language of the text it writes for a reader, as a BCP 47 tag. None when it writes none. */
  readerLanguage?: string;
  /** The model's ID where it's published or served: `google/gemini-embedding-2`. None for a rule. */
  model?: string;
  /** The model's name as a page's footer shows it: `Gemini Embedding 2`. A model has one, a rule none. */
  modelName?: string;
  /** The model's own version, when its ID doesn't pin one. */
  modelVersion?: string;
  /** The service that served the model, such as OpenRouter. None for a rule, or for a model run on the builder's machine. */
  provider?: string;
  /** The program that ran the model, such as an agent or a tokenizer. A model has a provider, a harness or both. */
  harness?: string;
  /** The code or prompt that made the rows: a path in this repo. */
  method: string;
  /** Moves when the method changes what it makes. */
  methodVersion: string;
  /** When the model ran, as an ISO 8601 date or time. None for a rule, which runs in every build. */
  ranAt?: string;
  /** What each row was made from, in words, naming the tables. */
  given: string;
  /**
   * A language model's prompt as sent, with each input a row fills in as \`{{table.column}}\`: what makes a run auditable.
   * None for a model that takes no prompt, such as a tokenizer or an embedding model.
   */
  prompt?: string;
  /** The request's parameters as sent, but the prompt and the inputs: temperature, token limits, settings. */
  parameters?: Record<string, unknown>;
  /** The JSON Schema the model's output was held to, when it answered in JSON. */
  outputSchema?: Record<string, unknown>;
  /** Real exchanges with the model, never written by hand. */
  examples?: readonly ProducerExample[];
}

const isLanguageTag = (tag: string) => {
  try {
    return Intl.getCanonicalLocales(tag)[0] === tag;
  } catch {
    return false;
  }
};

/**
 * Writes a `source` row: its values in the order of `sourceColumns`. A source a rule or a model made writes its
 * `producer` row too, and is of that kind; any other is a source that states its rows.
 */
export async function insertSource(db: Db, values: readonly string[], scope: SourceScope, producer?: Producer): Promise<void> {
  if (scope?.language === undefined || scope.corpus === undefined) throw new Error(`${values[0]}: state its language and corpus, null for none`);
  for (const tag of [scope.language, producer?.readerLanguage]) {
    if (tag != null && !isLanguageTag(tag)) throw new Error(`${values[0]}: ${JSON.stringify(tag)} isn't a BCP 47 tag`);
  }
  if (producer && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(producer.task)) throw new Error(`${values[0]}: ${JSON.stringify(producer.task)} isn't a task ID`);
  if (
    producer &&
    ((producer.model === undefined) !== (producer.kind === "rule") ||
      (producer.model === undefined) !== (producer.provider === undefined && producer.harness === undefined) ||
      (producer.model === undefined) !== (producer.modelName === undefined))
  ) {
    throw new Error(`${values[0]}: a model names its model, its display name and what ran it, and a rule names none of them`);
  }
  const columns = [...sourceColumns, "kind", "language", "corpus"];
  await db.unsafe(`INSERT INTO source (${columns.join(", ")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`, [
    ...values,
    producer?.kind ?? "source",
    scope.language,
    scope.corpus,
  ]);
  if (!producer) return;
  await db.unsafe(
    `INSERT INTO producer (source_id, model, model_name, model_version, provider, method, method_version, ran_at, given,
       prompt, parameters, output_schema, task, reader_language, harness)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::text::jsonb, $12::text::jsonb, $13, $14, $15)`,
    [
      values[0]!,
      producer.model ?? null,
      producer.modelName ?? null,
      producer.modelVersion ?? null,
      producer.provider ?? null,
      producer.method,
      producer.methodVersion,
      producer.ranAt ?? null,
      producer.given,
      producer.prompt ?? null,
      producer.parameters === undefined ? null : JSON.stringify(producer.parameters),
      producer.outputSchema === undefined ? null : JSON.stringify(producer.outputSchema),
      producer.task,
      producer.readerLanguage ?? null,
      producer.harness ?? null,
    ],
  );
  for (const [position, { messages, capturedAt, subject }] of (producer.examples ?? []).entries()) {
    await db.unsafe(
      "INSERT INTO producer_example (source_id, position, messages, captured_at, subject) VALUES ($1, $2, $3::text::jsonb, $4, $5::text::jsonb)",
      [values[0]!, position, JSON.stringify(messages), capturedAt, subject === undefined ? null : JSON.stringify(subject)],
    );
  }
}
