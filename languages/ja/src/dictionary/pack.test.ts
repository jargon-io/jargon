import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildPack } from "@jargon/build";
import { expect, test } from "vitest";
import { ingestJlpt } from "./jlpt.ts";
import type { JmdictFile } from "./jmdict.ts";
import type { JmnedictFile } from "./jmnedict.ts";
import type { Kanjidic2File } from "./kanjidic2.ts";
import { buildJapanesePacks, ingestDictionary } from "./pack.ts";
import { license, release } from "./pins.ts";
import { decodeWordfreq, ingestWordfreq, shareWordfreq } from "./wordfreq.ts";

async function sample<T>(name: string): Promise<T> {
  return JSON.parse(await readFile(new URL(`../../samples/${name}.json`, import.meta.url), "utf8")) as T;
}

const url = process.env.JARGON_TEST_DATABASE_URL;

test("refuses an existing source pack before reading any archives", async () => {
  const directory = await mkdtemp(join(tmpdir(), "jargon-ja-test-"));
  const output = join(directory, "ja");
  const existing = `${output}-kradfile`;
  try {
    await mkdir(existing);
    const marker = join(existing, "marker");
    await writeFile(marker, "existing pack");
    await expect(buildJapanesePacks("", output, { directory: join(directory, "missing") }))
      .rejects.toThrow(`${existing}: pack output already exists`);
    expect(await readFile(marker, "utf8")).toBe("existing pack");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test.skipIf(!url)("builds dictionary rows from the three pinned excerpts", async () => {
  const directory = await mkdtemp(join(tmpdir(), "jargon-ja-test-"));
  const [words, names, kanji] = await Promise.all([
    sample<JmdictFile>("jmdict"), sample<JmnedictFile>("jmnedict"), sample<Kanjidic2File>("kanjidic2"),
  ]);
  try {
    const pack = await buildPack(url!, join(directory, "ja"), { id: "ja", version: release, license, dependencies: [] }, async (db) => {
      await ingestDictionary(db, { jmdict: () => words, jmnedict: () => names, kanjidic2: () => kanji });

      const restrictedForms = await db<{ text: string }[]>`
        SELECT f.text FROM reading_form rf JOIN reading r ON r.id = rf.reading_id
        JOIN written_form f ON f.id = rf.written_form_id
        WHERE r.text = 'シーディープレーヤー' ORDER BY f.position`;
      expect(restrictedForms.map(({ text }) => text)).toEqual(["ＣＤプレーヤー", "シーディープレーヤー"]);
      const kanaOnly = await db<{ text: string }[]>`
        SELECT f.text FROM reading_form rf JOIN reading r ON r.id = rf.reading_id
        JOIN written_form f ON f.id = rf.written_form_id WHERE r.text = 'アソコ'`;
      expect(kanaOnly.map(({ text }) => text)).toEqual(["アソコ"]);
      const restrictedSense = await db<{ text: string }[]>`
        SELECT r.text FROM sense_reading sr JOIN reading r ON r.id = sr.reading_id
        JOIN sense s ON s.id = sr.sense_id JOIN lexeme l ON l.id = s.lexeme_id
        WHERE l.source_ref = '1000320' AND s.position = 1 ORDER BY r.position`;
      expect(restrictedSense.map(({ text }) => text)).toEqual(["あそこ", "あすこ", "アソコ"]);

      const nameRows = await db`
        SELECT l.kind, st.kind AS tag_kind, st.tag, g.language, g.text
        FROM lexeme l JOIN sense s ON s.lexeme_id = l.id JOIN sense_tag st ON st.sense_id = s.id
        JOIN gloss g ON g.sense_id = s.id WHERE l.source_id = 'jmnedict' ORDER BY l.source_ref`;
      expect(nameRows).toEqual([
        { kind: "name", tag_kind: "name-type", tag: "given", language: "en", text: "Chusen" },
        { kind: "name", tag_kind: "name-type", tag: "surname", language: "en", text: "Hashi" },
      ]);

      const kanjiVariant = await db`
        SELECT target.text FROM character_variant v JOIN character target ON target.codepoint = v.variant_codepoint
        WHERE v.codepoint = ascii('会')`;
      expect(kanjiVariant).toEqual([{ text: "會" }]);
      const meanings = await db<{ text: string; gloss_language: string }[]>`
        SELECT text, gloss_language FROM character_meaning WHERE codepoint = ascii('食') ORDER BY position`;
      expect(meanings[0]).toEqual({ text: "eat", gloss_language: "en" });
      const supplemental = await db`
        SELECT c.source_id, c.text, wc.position FROM written_form_character wc
        JOIN character c ON c.codepoint = wc.codepoint WHERE c.text = '𠮷'`;
      expect(supplemental).toEqual([{ source_id: "form-chars", text: "𠮷", position: 0 }]);
    });

    expect(pack.sources.map(({ id }) => id)).toEqual(["form-chars", "jmdict", "jmnedict", "kanjidic2"]);
    expect(pack.rowCounts.lexeme).toBe(8);
    expect(pack.rowCounts).not.toHaveProperty("character_stroke_count");
    expect(pack.rowCounts.lexeme_frequency).toBe(4);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 30_000);

test.skipIf(!url)("builds JLPT levels and reference frequencies from pinned excerpts", async () => {
  const directory = await mkdtemp(join(tmpdir(), "jargon-ja-reference-test-"));
  const [words, names, kanji] = await Promise.all([
    sample<JmdictFile>("jmdict"), sample<JmnedictFile>("jmnedict"), sample<Kanjidic2File>("kanjidic2"),
  ]);
  const excerpts = new URL("../../samples/", import.meta.url);
  try {
    const pack = await buildPack(url!, join(directory, "ja"), { id: "ja", version: release, license, dependencies: [] }, async (db) => {
      await ingestDictionary(db, { jmdict: () => words, jmnedict: () => names, kanjidic2: () => kanji });
      const lists = await Promise.all(["N1", "N5"].map(async (level) => ({
        level, csv: await readFile(new URL(`jlpt-${level.toLowerCase()}.csv`, excerpts), "utf8"),
      })));
      expect(await ingestJlpt(db, lists)).toEqual({ rows: 2, noEntry: 1, missing: 1, multiLevel: 1 });
      expect(await db`
        SELECT l.source_ref, a.level, a.rank FROM lexeme_level a JOIN lexeme l ON l.id = a.lexeme_id ORDER BY l.source_ref
      `).toEqual([
        { source_ref: "1000320", level: "N5", rank: 1 },
        { source_ref: "1358280", level: "N5", rank: 1 },
      ]);

      const frequencies = decodeWordfreq(await readFile(new URL("wordfreq.msgpack.gz", excerpts)));
      await ingestWordfreq(db, frequencies);
      expect(await shareWordfreq(db)).toEqual({ lexemes: 4, shared: 1, sharing: 2 });
      expect(await db`
        SELECT l.source_ref, f.text, a.value FROM lexeme_frequency a
        JOIN written_form f ON f.id = a.written_form_id JOIN lexeme l ON l.id = a.lexeme_id
        WHERE a.source_id = 'wordfreq-shares' ORDER BY l.source_ref
      `).toEqual([
        { source_ref: "1000320", text: "あそこ", value: 4.54 },
        { source_ref: "1237410", text: "橋", value: 4.54 },
        { source_ref: "1358280", text: "食べる", value: 4.92 },
        { source_ref: "2151440", text: "橋", value: 3.54 },
      ]);
      expect(await db`
        SELECT f.text, a.scheme, a.value FROM written_form_frequency a
        JOIN written_form f ON f.id = a.written_form_id JOIN lexeme l ON l.id = f.lexeme_id
        WHERE a.source_id = 'wordfreq' AND l.source_ref IN ('1358280', '1237410') ORDER BY a.value DESC
      `).toEqual([
        { text: "食べる", scheme: "zipf", value: 4.92 },
        { text: "橋", scheme: "zipf", value: 4.58 },
        { text: "はし", scheme: "spelling", value: 3.51 },
        { text: "たべる", scheme: "spelling", value: 3.18 },
      ]);
      expect(await db`
        SELECT f.text FROM written_form_frequency a JOIN written_form f ON f.id = a.written_form_id WHERE f.text = '彼処'
      `).toEqual([]);
    });
    expect(pack.sources.map(({ id }) => id)).toEqual([
      "form-chars", "jlpt-waller", "jmdict", "jmnedict", "kanjidic2", "wordfreq", "wordfreq-shares",
    ]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 30_000);
