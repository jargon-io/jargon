import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { connect, loadDataset } from "@jargon/db";
import { insertSource, type Db } from "@jargon/db/build";
import { buildPack, type PackManifest, type PackMetadata } from "./pack.ts";

const adminUrl = process.env.JARGON_TEST_DATABASE_URL;
const license = "CC0-1.0";
const cli = fileURLToPath(new URL("../../db/src/load-cli.ts", import.meta.url));
const run = promisify(execFile);

describe.skipIf(!adminUrl)("compose a dataset from packs", () => {
  const database = `compose_${randomUUID().replaceAll("-", "")}`;
  let url: string;
  let root: string;
  let lexicon: PackManifest;
  let first: PackManifest;
  let second: PackManifest;
  const dir = (id: string) => join(root, id);
  const build = (id: string, dependencies: PackMetadata["dependencies"], ingest: (db: Db) => Promise<void>) =>
    buildPack(url, dir(id), { id, version: "1", license, dependencies }, ingest);
  const requirePack = ({ id, contentHash }: PackManifest) => ({ id, contentHash });
  const source = (db: Db, id: string) => insertSource(db, [id, id, "Fixture", "1", "", "", "", license, "", ""], { language: null, corpus: null });
  const options = { keep: false, vectorIndexes: false } as const;
  const load = (...ids: string[]) => loadDataset(url, ids.map(dir), options);

  beforeAll(async () => {
    const admin = connect(adminUrl!);
    try {
      await admin`CREATE DATABASE ${admin(database)}`;
    } finally {
      await admin.end();
    }
    const target = new URL(adminUrl!);
    target.pathname = `/${database}`;
    url = target.href;
    root = await mkdtemp(join(tmpdir(), "jargon-compose-"));
    lexicon = await build("language", [], async (db) => {
      await source(db, "dictionary");
      await db`INSERT INTO lexeme (id, source_id, source_ref, language, kind) VALUES (8, 'dictionary', '1', 'ja', 'word')`;
      await db`INSERT INTO written_form (lexeme_id, source_id, text, script, position) VALUES (8, 'dictionary', '語', 'Jpan', 0)`;
      await db`INSERT INTO sense (id, lexeme_id, source_id, position) VALUES (9, 8, 'dictionary', 0)`;
    });
    const corpus = (id: string, text: string) => build(id, [requirePack(lexicon)], async (db) => {
      await source(db, id);
      await db`INSERT INTO sentence (id, source_id, source_ref, language, text, license)
        VALUES (1, ${id}, '1', 'ja', ${text}, ${license}), (2, ${id}, '2', 'en', ${id}, ${license})`;
      await db`INSERT INTO sentence_token (source_id, sentence_id, position, surface, lexeme_id) VALUES (${id}, 1, 0, '語', 8)`;
      await db`INSERT INTO translation (source_id, sentence_id, translation_id) VALUES (${id}, 1, 2)`;
      await db`INSERT INTO translation_choice (source_id, sentence_id, translation_id) VALUES (${id}, 1, 2)`;
      await db`INSERT INTO gloss (sense_id, source_id, language, text, position) VALUES (9, ${id}, 'en', ${`annotated ${id}`}, 0)`;
      await db`INSERT INTO derivation (source_id, table_name, row_key, input_table, input_key, role)
        VALUES (${id}, 'translation', '[1,2]', 'lexeme', '[8]', 'given')`;
    });
    [first, second] = await Promise.all([corpus("one", "語。"), corpus("two", "語！")]);
  }, 30_000);

  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true });
    const admin = connect(adminUrl!);
    try {
      await admin`DROP DATABASE IF EXISTS ${admin(database)} WITH (FORCE)`;
    } finally {
      await admin.end();
    }
  });

  test("remaps overlapping rows, finishes the union once and removes an omitted pack's rows", async () => {
    const messages: string[] = [];
    const all = await loadDataset(url, [dir("two"), dir("language"), dir("one")], { ...options, log: (line) => messages.push(line) });
    const same = await load("one", "two", "language");
    const partial = await load("language", "two");
    const single = await loadDataset(url, dir("language"), options);
    expect(await load("language")).toMatchObject({ id: single.id, added: false });
    expect(same).toEqual({ ...all, added: false });
    expect(partial.id).not.toBe(all.id);
    expect(messages.filter((line) => line.startsWith("finish: ")).map((line) => line.split(" ")[1]))
      .toEqual(["search", "ratings", "indexes", "analyze"]);

    const selected = await run(process.execPath, [cli, root], {
      env: { ...process.env, DATABASE_URL: url, JARGON_PACKS: "one, language,two", JARGON_VECTOR_INDEXES: "no", JARGON_KEEP: "5" },
    });
    expect(selected.stdout.trim()).toBe(all.id);

    const merged = connect(url, { schema: all.schema });
    const subset = connect(url, { schema: partial.schema });
    try {
      expect(await merged`SELECT c.sentence_id, c.translation_id, s.source_id, t.source_id AS translated_by
        FROM translation_choice c JOIN sentence s ON s.id = c.sentence_id JOIN sentence t ON t.id = c.translation_id
        ORDER BY c.sentence_id`).toEqual([
        { sentence_id: 1, translation_id: 2, source_id: "one", translated_by: "one" },
        { sentence_id: 3, translation_id: 4, source_id: "two", translated_by: "two" },
      ]);
      expect(await merged`SELECT row_key, input_key FROM derivation ORDER BY source_id`).toEqual([
        { row_key: [1, 2], input_key: [8] }, { row_key: [3, 4], input_key: [8] },
      ]);
      expect(await merged`SELECT sentence_id, lexeme_id FROM lexeme_sentence ORDER BY sentence_id`).toEqual([
        { sentence_id: 1, lexeme_id: 8 }, { sentence_id: 3, lexeme_id: 8 },
      ]);
      expect(await merged`SELECT sentence_id FROM sentence_rating ORDER BY sentence_id`).toEqual([{ sentence_id: 1 }, { sentence_id: 3 }]);
      expect(await merged`SELECT sense_id, source_id FROM gloss WHERE tsv @@ to_tsquery('simple', 'annotated') ORDER BY id`).toEqual([
        { sense_id: 9, source_id: "one" }, { sense_id: 9, source_id: "two" },
      ]);
      expect(await subset`SELECT DISTINCT source_id FROM sentence`).toEqual([{ source_id: "two" }]);
      expect(await subset`SELECT id FROM source WHERE id = 'one'`).toEqual([]);
      expect(await subset`SELECT sentence_id, lexeme_id FROM lexeme_sentence`).toEqual([{ sentence_id: 1, lexeme_id: 8 }]);
      expect(await merged`INSERT INTO sentence (source_id, source_ref, language, text, license)
        VALUES ('two', '3', 'ja', '。', ${license}) RETURNING id`).toEqual([{ id: 5 }]);
    } finally {
      await Promise.all([merged.end(), subset.end()]);
    }
  }, 30_000);

  test("checks dependency hashes and source ownership before connecting", async () => {
    const invalid = (...ids: string[]) => loadDataset("invalid URL", ids.map(dir), options);
    await expect(invalid("one")).rejects.toThrow(/one requires missing pack language/);
    await build("wrong-hash", [{ id: lexicon.id, contentHash: "0".repeat(64) }], (db) => source(db, "different"));
    await expect(invalid("language", "wrong-hash")).rejects.toThrow(/wrong-hash requires language with content hash/);
    await build("duplicate", [], (db) => source(db, "dictionary"));
    await expect(invalid("language", "duplicate")).rejects.toThrow(/Duplicate source dictionary/);
    await expect(invalid("one", "one", "language")).rejects.toThrow(/Duplicate pack ID one/);
    await expect(run(process.execPath, [cli, root, "old"], {
      env: { ...process.env, DATABASE_URL: url, JARGON_PACKS: undefined },
    })).rejects.toThrow(/Dataset schema old differs/);
    await expect(run(process.execPath, [cli, dir("absent"), dir("also-absent")], {
      env: { ...process.env, DATABASE_URL: url, JARGON_PACKS: undefined },
    })).rejects.toThrow(/ENOENT/);
  }, 30_000);

  test("resolves a dependency's shifted ID and rejects an ambiguous ID", async () => {
    const annotations = (id: string, dependencies: PackMetadata["dependencies"]) => build(id, dependencies, async (db) => {
      await source(db, id);
      await db`INSERT INTO sentence_hidden (sentence_id, source_id, kind) VALUES (1, ${id}, 'other')`;
    });
    await annotations("uses-two", [requirePack(second)]);
    const { schema } = await load("uses-two", "two", "one", "language");
    const db = connect(url, { schema });
    try {
      expect(await db`SELECT s.id, s.source_id FROM sentence_hidden h JOIN sentence s ON s.id = h.sentence_id`)
        .toEqual([{ id: 3, source_id: "two" }]);
    } finally {
      await db.end();
    }
    await annotations("ambiguous", [requirePack(first), requirePack(second)]);
    await expect(load("ambiguous", "two", "one", "language")).rejects.toThrow(/Missing or ambiguous pack reference sentence_hidden.sentence_id/);
  }, 30_000);

  test("a pack's local row takes precedence over the same raw ID in a dependency", async () => {
    await build("local", [requirePack(first)], async (db) => {
      await source(db, "local");
      await db`INSERT INTO sentence (id, source_id, source_ref, language, text, license)
        VALUES (1, 'local', '1', 'ja', '。', ${license})`;
      await db`INSERT INTO sentence_hidden (sentence_id, source_id, kind) VALUES (1, 'local', 'other')`;
    });
    const { schema } = await load("local", "one", "language");
    const db = connect(url, { schema });
    try {
      expect(await db`SELECT s.source_id FROM sentence_hidden h JOIN sentence s ON s.id = h.sentence_id`)
        .toEqual([{ source_id: "local" }]);
    } finally {
      await db.end();
    }
  }, 30_000);

  test("rejects fractional provenance IDs before they can resolve to another row", async () => {
    await build("fractional", [requirePack(lexicon)], async (db) => {
      await source(db, "fractional");
      await db`INSERT INTO derivation (source_id, table_name, row_key, input_table, input_key, role)
        VALUES ('fractional', 'lexeme', '[8.5]', 'lexeme', '[8]', 'given')`;
    });
    await expect(load("fractional", "language")).rejects.toThrow(/Invalid provenance reference derivation.row_key \(ID 8.5\)/);
  }, 30_000);
});
