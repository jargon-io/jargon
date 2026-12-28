import { copy, type Db } from "@jargon/db/build";

export { insertSource, type Db } from "@jargon/db/build";

/** Buffers one batch of COPY rows. Table and column names come from the ingest code. */
export class CopyRows {
  readonly #tables = new Map<string, { columns: readonly string[]; rows: unknown[][] }>();

  add(table: string, columns: readonly string[], ...values: unknown[]): void {
    let batch = this.#tables.get(table);
    if (!batch) {
      batch = { columns, rows: [] };
      this.#tables.set(table, batch);
    } else if (batch.columns !== columns && batch.columns.join() !== columns.join()) {
      throw new Error(`${table}: inconsistent COPY columns`);
    }
    if (values.length !== columns.length) throw new Error(`${table}: wrong number of COPY values`);
    batch.rows.push(values);
  }

  async flush(db: Db): Promise<void> {
    for (const [table, { columns, rows }] of this.#tables) await copy(db, table, columns, rows);
    this.#tables.clear();
  }
}
