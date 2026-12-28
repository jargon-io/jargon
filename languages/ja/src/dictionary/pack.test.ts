import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildPack } from "@jargon/build";
import { expect, test } from "vitest";
import type { JmdictFile } from "./jmdict.ts";
import type { JmnedictFile } from "./jmnedict.ts";
import type { Kanjidic2File } from "./kanjidic2.ts";
import { buildJapanesePacks, ingestDictionary } from "./pack.ts";
import { license, release } from "./pins.ts";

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
        JOIN gloss g ON g.sense_id = s.id WHERE l.source_id = 'jmnedict'`;
      expect(nameRows).toEqual([{ kind: "name", tag_kind: "name-type", tag: "given", language: "en", text: "Chusen" }]);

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
    expect(pack.rowCounts.lexeme).toBe(5);
    expect(pack.rowCounts).not.toHaveProperty("character_stroke_count");
    expect(pack.rowCounts).not.toHaveProperty("lexeme_frequency");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 30_000);
