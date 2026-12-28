import type { Db } from "./dataset.ts";
import { copyPack, stagedTable, type PackInput, type PackTables } from "./load-copy.ts";

interface IdColumn {
  table: string;
  name: string;
  target: string;
  owner: boolean;
  keyIndex: number | null;
}

/** Trace identity keys through foreign keys, including keys inherited through composite references. */
export async function idColumns(db: Db): Promise<IdColumn[]> {
  return db<IdColumn[]>`
    WITH RECURSIVE foreign_columns AS (
      SELECT conrelid AS child, confrelid AS parent, child_col, parent_col
      FROM pg_constraint
      CROSS JOIN LATERAL unnest(conkey, confkey) AS col(child_col, parent_col)
      WHERE connamespace = current_schema()::regnamespace AND contype = 'f'
    ), ids (relation, col, target) AS (
      SELECT attrelid, attnum, attrelid FROM pg_attribute JOIN pg_class ON oid = attrelid
      WHERE relnamespace = current_schema()::regnamespace AND attidentity <> '' AND attname = 'id'
      UNION
      SELECT f.child, f.child_col, ids.target FROM ids
      JOIN foreign_columns f ON f.parent = ids.relation AND f.parent_col = ids.col
    )
    SELECT source.relname AS "table", quote_ident(a.attname) AS name, target.relname AS target,
           (relation = target.oid AND a.attname = 'id') AS owner,
           array_position(pk.conkey, col) - 1 AS "keyIndex"
    FROM ids
    JOIN pg_class source ON source.oid = relation
    JOIN pg_class target ON target.oid = ids.target
    JOIN pg_attribute a ON a.attrelid = relation AND a.attnum = col
    LEFT JOIN pg_constraint pk ON pk.conrelid = relation AND pk.contype = 'p'
    ORDER BY source.relname, a.attname`;
}

interface IdRange {
  first: number;
  last: number;
  offset: number;
}

type PackRanges = ReadonlyMap<string, IdRange>;

async function allocateIds(db: Db, ids: IdColumn[], staged: PackTables, lastIds: Map<string, number>, packId: string) {
  const ranges = new Map<string, IdRange>();
  for (const { table, owner } of ids) {
    if (!owner || !staged.has(table)) continue;
    const [range] = await db<{ first: number; last: number }[]>`
      SELECT min(id) AS first, max(id) AS last FROM ${db.unsafe(stagedTable(table))}`;
    const { first, last } = range!;
    const offset = Math.max(0, (lastIds.get(table) ?? 0) + 1 - first);
    if (first < 1 || last + offset > 2_147_483_647) throw new Error(`Pack ${packId}: IDs for ${table} fall outside the integer ID range`);
    ranges.set(table, { first, last, offset });
    lastIds.set(table, last + offset);
  }
  return ranges;
}

function shifted(id: string, offset: number): string {
  return offset === 0 ? id : `(${id} + ${offset})`;
}

/** A reference looks in its own pack first, then in the declared dependencies. */
function reference(column: IdColumn, id: string, local: PackRanges, dependencies: PackRanges[], exact = false): string {
  const { table, name, target } = column;
  const own = local.get(target);
  const external = dependencies.flatMap((pack) => pack.get(target) ?? []);
  const fail = `pg_temp.reject_pack_id('Missing or ambiguous pack reference', '${table}.${name}', (${id})::text)`;
  const within = (range: IdRange) => `${id} BETWEEN ${range.first} AND ${range.last}`;
  const exists = (relation: string, value: string) => `EXISTS (SELECT FROM ${relation} WHERE id = ${value})`;
  const alternative = (range: IdRange, isLocal: boolean) => {
    const value = shifted(id, range.offset);
    const present = isLocal ? exists(stagedTable(target), id) : exists(target, value);
    return `${within(range)} AND ${present}`;
  };

  const conditions: string[] = [`WHEN ${id} IS NULL THEN NULL`];
  if (own) {
    const present = exact || external.length ? alternative(own, true) : within(own);
    conditions.push(`WHEN ${present} THEN ${shifted(id, own.offset)}`);
  }
  if (external.length === 1) {
    const range = external[0]!;
    const present = exact ? alternative(range, false) : within(range);
    conditions.push(`WHEN ${present} THEN ${shifted(id, range.offset)}`);
  } else if (external.length > 1) {
    const candidates = external.map((range) => `SELECT ${shifted(id, range.offset)} AS id WHERE ${alternative(range, false)}`);
    return `CASE ${conditions.join(" ")} ELSE (
      SELECT CASE WHEN count(*) = 1 THEN min(id) ELSE ${fail} END FROM (${candidates.join(" UNION ALL ")}) matches
    ) END`;
  }
  return `CASE ${conditions.join(" ")} ELSE ${fail} END`;
}

/** Provenance keys encode primary-key columns as JSON arrays in key order. */
function derivationKey(key: string, table: string, byTable: Map<string, IdColumn[]>, local: PackRanges, dependencies: PackRanges[]): string {
  const cases = [...byTable].flatMap(([target, columns]) => {
    let updated = `incoming.${key}`;
    for (const column of columns) {
      if (column.keyIndex === null) continue;
      const item = `incoming.${key}->${column.keyIndex}`;
      const id = `pg_temp.provenance_pack_id(${item}, 'derivation.${key}')`;
      const value = reference(column, id, local, dependencies, true);
      updated = `jsonb_set(${updated}, '{${column.keyIndex}}', coalesce(to_jsonb(${value}), ${item}, 'null'::jsonb), false)`;
    }
    return updated === `incoming.${key}` ? [] : [`WHEN '${target}' THEN ${updated}`];
  });
  return `CASE WHEN jsonb_typeof(incoming.${key}) = 'array'
    THEN CASE incoming.${table} ${cases.join(" ")} ELSE incoming.${key} END ELSE incoming.${key} END`;
}

/** Merge in dependency order so a reference can reuse the loaded dependency's key and offset. */
export async function mergePacks(db: Db, packs: PackInput[], ids: IdColumn[], log?: (line: string) => void): Promise<PackTables> {
  const byTable = new Map<string, IdColumn[]>();
  for (const column of ids) {
    const columns = byTable.get(column.table) ?? [];
    columns.push(column);
    byTable.set(column.table, columns);
  }
  const lastIds = new Map<string, number>();
  const packRanges = new Map<string, PackRanges>();
  const loaded: PackTables = new Map();
  await db.unsafe(`CREATE OR REPLACE FUNCTION pg_temp.reject_pack_id(problem text, col text, id text) RETURNS integer
    LANGUAGE plpgsql IMMUTABLE AS $$ BEGIN
      RAISE EXCEPTION '% % (ID %)', problem, col, id;
    END $$;
    CREATE OR REPLACE FUNCTION pg_temp.provenance_pack_id(value jsonb, col text) RETURNS integer
    LANGUAGE plpgsql IMMUTABLE STRICT AS $$
    DECLARE id numeric;
    BEGIN
      IF jsonb_typeof(value) <> 'number' THEN RETURN NULL; END IF;
      id := value::numeric;
      IF id < 1 OR id > 2147483647 OR id <> trunc(id) THEN
        RETURN pg_temp.reject_pack_id('Invalid provenance reference', col, value::text);
      END IF;
      RETURN id::integer;
    END $$`);

  for (const pack of packs) {
    const { id, dependencies } = pack.manifest!;
    const deps = dependencies.map((dependency) => packRanges.get(dependency.id)!);
    const staged = await copyPack(db, pack, log, true);
    const local = await allocateIds(db, ids, staged, lastIds, id);
    for (const table of local.keys()) {
      if (staged.has("derivation") || deps.some((pack) => pack.has(table))) {
        await db.unsafe(`CREATE INDEX ON ${stagedTable(table)} (id)`);
      }
    }
    for (const [table, columns] of staged) {
      const names = columns.map(({ sqlName }) => sqlName);
      const mapped = new Map((byTable.get(table) ?? []).map((column) => [column.name, column]));
      const values = names.map((name) => {
        const column = mapped.get(name);
        if (column?.owner) return shifted(`incoming.${name}`, local.get(table)!.offset);
        if (column) return reference(column, `incoming.${name}`, local, deps);
        if (table === "derivation" && name === "row_key") return derivationKey(name, "table_name", byTable, local, deps);
        if (table === "derivation" && name === "input_key") return derivationKey(name, "input_table", byTable, local, deps);
        return `incoming.${name}`;
      });
      try {
        await db.unsafe(`INSERT INTO ${table} (${names.join(", ")}) SELECT ${values.join(", ")} FROM ${stagedTable(table)} AS incoming`);
      } catch (cause) {
        throw new Error(`Pack ${id}, table ${table}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
      }
      loaded.set(table, columns);
    }
    await db.unsafe(`DROP TABLE ${[...staged.keys()].map(stagedTable).join(", ")}`);
    packRanges.set(id, local);
  }
  await db.unsafe("DROP FUNCTION pg_temp.provenance_pack_id(jsonb, text), pg_temp.reject_pack_id(text, text, text)");
  return loaded;
}
