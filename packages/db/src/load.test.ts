import { randomUUID } from "node:crypto";
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { loadDataset, schemaVersion } from "./index.ts";
import { connect, createDatasetSchema, ensureVector, insertSource } from "./dataset.ts";
import { writeCopy } from "./export.ts";
import { wordRating } from "./difficulty.ts";

const adminUrl = process.env.JARGON_TEST_DATABASE_URL;
if (process.env.CI && !adminUrl) throw new Error("JARGON_TEST_DATABASE_URL is required in CI");

describe.skipIf(!adminUrl)("dataset load", () => {
  const name = `copy_${randomUUID().replaceAll("-", "")}`;
  let url: string;
  let fixture: string;
  const options = { schemaVersion };

  beforeAll(async () => {
    const admin = connect(adminUrl!);
    try {
      await admin`CREATE DATABASE ${admin(name)}`;
      await admin`ALTER DATABASE ${admin(name)} SET default_transaction_isolation TO 'repeatable read'`;
    } finally {
      await admin.end();
    }
    const database = new URL(adminUrl!);
    database.pathname = `/${name}`;
    url = database.href;
    fixture = await mkdtemp(join(tmpdir(), "jargon-copy-"));

    const seed = connect(url);
    const peer = connect(url);
    try {
      await Promise.all([ensureVector(seed), ensureVector(peer)]);
      await seed.begin(async (source) => {
        await createDatasetSchema(source, "fixture");
        for (const id of ["lexicon", "sentences", "counts-renamed"]) {
          await insertSource(source, [id, id, "Fixture", "1", "", "", "", "CC0-1.0", "", ""]);
        }
        await insertSource(source, ["shares-renamed", "Shares", "Fixture", "1", "", "", "", "CC0-1.0", "", ""], {
          kind: "rule", method: "fixture", methodVersion: "1", given: "counts",
        });
        await source.unsafe(`
          INSERT INTO lexeme (id, source_id, source_ref, language, kind) VALUES (8, 'lexicon', 'a', 'ja', 'word');
          INSERT INTO written_form (id, lexeme_id, source_id, text, script, position) VALUES (12, 8, 'lexicon', 'たべる', 'Jpan', 0);
          INSERT INTO sense (id, lexeme_id, source_id, position) VALUES (24, 8, 'lexicon', 0);
          INSERT INTO gloss (id, sense_id, source_id, language, text, position) VALUES (64, 24, 'lexicon', 'en', 're-enter café', 0);
          INSERT INTO lexeme_frequency (lexeme_id, source_id, scheme, value, written_form_id)
            VALUES (8, 'shares-renamed', 'zipf', 3, 12);
          INSERT INTO written_form_frequency (written_form_id, source_id, scheme, key, value)
            VALUES (12, 'shares-renamed', 'zipf', 'たべる', 3), (12, 'counts-renamed', 'zipf', 'たべる', 6);
          INSERT INTO sentence (id, source_id, source_ref, language, text, license)
            VALUES (28, 'sentences', 'a', 'ja', 'たべる', 'CC0-1.0'),
                   (29, 'sentences', 'b', 'ja', 'たべる', 'CC0-1.0');
          INSERT INTO sentence_token (sentence_id, position, source_id, surface, lexeme_id)
            VALUES (28, 0, 'sentences', 'たべる', 8), (29, 0, 'sentences', 'たべる', 8);
          INSERT INTO sense_vector (sense_id, source_id, embedding)
            VALUES (24, 'lexicon', array_fill(0.25::real, ARRAY[768])::halfvec);
        `);
        for (const table of ["source", "producer", "lexeme", "written_form", "sense", "gloss",
          "lexeme_frequency", "written_form_frequency", "sentence", "sentence_token", "sense_vector"]) {
          await writeCopy(source, `SELECT * FROM ${table}`, join(fixture, `${table}.copy.zst`));
        }
      });
    } finally {
      await Promise.all([seed.end(), peer.end()]);
    }
  }, 30_000);

  afterAll(async () => {
    if (fixture) await rm(fixture, { recursive: true, force: true });
    const admin = connect(adminUrl!);
    try {
      await admin`DROP DATABASE IF EXISTS ${admin(name)} WITH (FORCE)`;
    } finally {
      await admin.end();
    }
  });

  test("rejects a different schema version before connecting", async () => {
    await expect(loadDataset("invalid URL", fixture, { schemaVersion: "old" })).rejects.toThrow(/required schema/);
  });

  test("rejects unknown COPY files before connecting", async () => {
    const dir = await mkdtemp(join(tmpdir(), "jargon-unknown-"));
    try {
      await writeFile(join(dir, "unknown.copy.zst"), "");
      await expect(loadDataset("invalid URL", dir, options)).rejects.toThrow("Invalid dataset member unknown.copy.zst");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("rejects a misnamed COPY file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "jargon-misnamed-"));
    try {
      await writeFile(join(dir, "source.copy.zstd"), "");
      await expect(loadDataset("invalid URL", dir, options)).rejects.toThrow("Invalid dataset member source.copy.zstd");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("discards a failed copy and lets a retry publish once", async () => {
    const dir = await mkdtemp(join(tmpdir(), "jargon-invalid-"));
    try {
      await copyFile(join(fixture, "source.copy.zst"), join(dir, "source.copy.zst"));
      await writeFile(join(dir, "gloss.copy.zst"), zstdCompressSync("invalid COPY"));
      await expect(loadDataset(url, dir, options)).rejects.toThrow();
      const admin = connect(url);
      try {
        expect(await admin`SELECT to_regnamespace('jargon_build') AS build,
          to_regclass('public.jargon_dataset') AS registry`).toEqual([{ build: null, registry: null }]);
      } finally {
        await admin.end();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }

    const results = await Promise.all([loadDataset(url, fixture, options), loadDataset(url, fixture, options)]);
    expect(results.map(({ added }) => added).sort()).toEqual([false, true]);
    expect(results[1]?.id).toBe(results[0]?.id);
    const loaded = connect(url, { schema: results[0]!.schema });
    try {
      expect(await loaded`SELECT schema_version FROM public.jargon_dataset`).toEqual([{ schema_version: schemaVersion }]);
      expect(await loaded`SELECT id FROM gloss WHERE tsv @@ to_tsquery('simple', 'enter & cafe')`).toEqual([{ id: 64 }]);
      expect(await loaded`SELECT sentence_id FROM lexeme_sentence WHERE lexeme_id = 8`).toEqual([{ sentence_id: 28 }]);
      expect(await loaded`SELECT lexeme_id, counted FROM spelling_rank`).toEqual([{ lexeme_id: 8, counted: true }]);
      expect(await loaded`SELECT rating FROM kana_rating`).toEqual([{ rating: wordRating(6) }]);
      expect(await loaded`SELECT rating FROM lexeme_rating`).toEqual([{ rating: wordRating(3) }]);
      expect(await loaded`SELECT DISTINCT relpersistence FROM pg_class
        WHERE relnamespace = current_schema()::regnamespace AND relkind IN ('r', 'i', 'S')`).toEqual([{ relpersistence: "u" }]);
      expect(await loaded`SELECT vector_dims(embedding) AS dimensions FROM sense_vector`).toEqual([{ dimensions: 768 }]);
      expect(await loaded`SELECT to_regclass('sentence_link_verdict') AS verdict`).toEqual([{ verdict: null }]);
      expect(await loaded`SELECT count(*) AS matches FROM grammar_point_match_sentence`).toEqual([{ matches: 0 }]);
      expect(await loaded`
        INSERT INTO gloss (sense_id, source_id, language, text, position, search)
        VALUES (24, 'lexicon', 'en', 'enter again', 1, 'enter again') RETURNING id`
      ).toEqual([{ id: 65 }]);
    } finally {
      await loaded.end();
    }
  }, 30_000);

  test("loads with and without HNSW as different datasets", async () => {
    const scan = await loadDataset(url, fixture, { ...options, vectorIndexes: false, keep: 2 });
    const indexed = await loadDataset(url, fixture, { ...options, keep: 2 });
    expect(scan.id).not.toBe(indexed.id);
    const sql = connect(url);
    try {
      expect(await sql`
        SELECT to_regclass(${scan.schema + ".sense_vector_hnsw"}) IS NOT NULL AS scan,
               to_regclass(${indexed.schema + ".sense_vector_hnsw"}) IS NOT NULL AS indexed`
      ).toEqual([{ scan: false, indexed: true }]);
      const [oldest] = await sql<{ id: string; seeded_at: Date }[]>`
        SELECT id, seeded_at FROM public.jargon_dataset ORDER BY seeded_at, id LIMIT 1`;
      const repeated = await loadDataset(url, fixture, { ...options, vectorIndexes: oldest!.id === indexed.id, keep: 1 });
      expect(repeated).toEqual({ id: oldest!.id, schema: `jargon_${oldest!.id}`, added: false });
      expect(await sql`SELECT seeded_at FROM public.jargon_dataset WHERE id = ${oldest!.id}`)
        .toEqual([{ seeded_at: oldest!.seeded_at }]);
      expect(await sql`SELECT to_regnamespace(${repeated.schema}) IS NOT NULL AS present`).toEqual([{ present: true }]);
    } finally {
      await sql.end();
    }
  }, 30_000);

  test("publishes when a reader delays pruning an older schema", async () => {
    const old = await loadDataset(url, fixture, options);
    const dir = await mkdtemp(join(tmpdir(), "jargon-prune-"));
    const reader = connect(url, { schema: old.schema });
    const messages: string[] = [];
    try {
      await writeCopy(reader, "SELECT * FROM source WHERE kind = 'source'", join(dir, "source.copy.zst"));
      const current = await reader.begin(async (db) => {
        await db`SELECT count(*) FROM source`;
        const result = await loadDataset(url, dir, { ...options, keep: 1, log: (line) => messages.push(line) });
        expect(result.added).toBe(true);
        expect(messages.some((line) => line.startsWith("load: could not prune"))).toBe(true);
        return result;
      });
      expect((await loadDataset(url, dir, { ...options, keep: 1 })).added).toBe(false);
      expect(await reader`SELECT id FROM public.jargon_dataset`).toEqual([{ id: current.id }]);
      expect(await reader`SELECT to_regnamespace(${old.schema}) AS old_schema`).toEqual([{ old_schema: null }]);
      await reader`UPDATE public.jargon_dataset SET schema_version = 'other-version' WHERE id = ${current.id}`;
      const compatible = await loadDataset(url, fixture, { ...options, keep: 1 });
      expect(await reader`SELECT id FROM public.jargon_dataset ORDER BY id`).toEqual(
        [current.id, compatible.id].sort().map((id) => ({ id })),
      );
    } finally {
      await reader.end();
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
