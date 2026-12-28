import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { buildPack } from "@jargon/build";
import { expect, test } from "vitest";
import { ingestTatoeba } from "./pack.ts";
import { license, release } from "./pin.ts";

const url = process.env.JARGON_TEST_DATABASE_URL;

test.skipIf(!url)("keeps licensed sentences and direct links from a snapshot excerpt", async () => {
  const directory = await mkdtemp(join(tmpdir(), "jargon-tatoeba-test-"));
  try {
    const excerpt = await readFile(new URL("../samples/sentences.jsonl", import.meta.url), "utf8");
    const lines = excerpt.trimEnd().split("\n");
    const cc0 = JSON.parse(lines[4]!);
    cc0.author = null;
    cc0.translations.push(cc0.translations[0],
      { ...cc0.translations[0], id: 10, license: null },
      { ...cc0.translations[0], id: 11, license: "unknown" });
    lines[4] = JSON.stringify(cc0);
    lines.push(JSON.stringify({ ...cc0, id: 12, license: null,
      translations: [{ ...cc0.translations[0], id: 13 }] }));
    const snapshot = gzipSync(lines.join("\n") + "\n");
    const pack = await buildPack(url!, join(directory, "tatoeba"), { id: "tatoeba", version: release, license, dependencies: [] }, async (db) => {
      await ingestTatoeba(db, snapshot);
      expect(await db`SELECT id, source_ref, language, author, license FROM sentence ORDER BY id`).toEqual([
        { id: 1297, source_ref: "1297", language: "ja", author: "xtofu80", license },
        { id: 1401, source_ref: "1401", language: "en", author: "chanchan", license },
        { id: 4724, source_ref: "4724", language: "en", author: "fcbond", license },
        { id: 4820, source_ref: "4820", language: "ja", author: "mookeee", license },
        { id: 75643, source_ref: "75643", language: "ja", author: null, license },
        { id: 328075, source_ref: "328075", language: "en", author: "AlanF_US", license },
        { id: 1277691, source_ref: "1277691", language: "en", author: null, license },
        { id: 10359127, source_ref: "10359127", language: "en", author: "Raizin", license: "CC0-1.0" },
        { id: 10359138, source_ref: "10359138", language: "ja", author: null, license: "CC0-1.0" },
        { id: 13492206, source_ref: "13492206", language: "ja", author: "Gardenia", license },
      ]);
      const [long] = await db<{ text: string }[]>`SELECT text FROM sentence WHERE id = 13492206`;
      expect(long?.text).toBe(JSON.parse(lines[5]!).text);
      expect(long?.text).toContain("\u2028");
      expect(await db`SELECT sentence_id, translation_id FROM translation ORDER BY sentence_id, translation_id`).toEqual([
        { sentence_id: 1297, translation_id: 4724 },
        { sentence_id: 1401, translation_id: 4820 },
        { sentence_id: 4724, translation_id: 1297 },
        { sentence_id: 4820, translation_id: 1401 },
        { sentence_id: 4820, translation_id: 1277691 },
        { sentence_id: 75643, translation_id: 328075 },
        { sentence_id: 328075, translation_id: 75643 },
        { sentence_id: 1277691, translation_id: 4820 },
        { sentence_id: 10359127, translation_id: 10359138 },
        { sentence_id: 10359138, translation_id: 10359127 },
      ]);
    });
    expect(pack.rowCounts).toEqual({ source: 1, sentence: 10, translation: 10 });
    expect(pack.dependencies).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 30_000);
