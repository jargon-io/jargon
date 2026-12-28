import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildPack, insertSource } from "@jargon/build";
import { expect, test } from "vitest";
import { ingestJoyo, pinnedJoyo } from "./joyo.ts";
import { ingestKanjivg, parseKanjivg } from "./kanjivg.ts";
import { ingestKradfile, type KradfileFile } from "./kradfile.ts";

const samples = new URL("../../samples/", import.meta.url);
const xml = readFileSync(new URL("kanjivg.xml", samples), "utf8");
const url = process.env.JARGON_TEST_DATABASE_URL;
const joyo = pinnedJoyo();

test("reads the Han and non-Han glyphs in the KanjiVG excerpt", () => {
  expect([...parseKanjivg(xml)].map(({ codepoint }) => String.fromCodePoint(codepoint)).join("")).toBe("あ学準衡見語雨");
});

test("keeps the codepoints used in the jōyō table", () => {
  expect(joyo).toHaveLength(2136);
  expect(joyo).toEqual(expect.arrayContaining(["𠮟", "塡", "剝", "頰"]));
  expect(joyo).not.toContain("學");
});

test.skipIf(!url)("writes stroke order, JIS X 0208 parts and general-use membership", async () => {
  const temp = await mkdtemp(join(tmpdir(), "jargon-ja-characters-"));
  try {
    await buildPack(url!, join(temp, "sample"), { id: "sample", version: "1", license: "CC0-1.0", dependencies: [] }, async (db) => {
      await insertSource(db, ["sample", "Sample characters", "Sample", "1", "", "", "", "CC0-1.0", "", ""], { language: null, corpus: null });
      const known = new Set<number>();
      for (const text of ["学", "學", "休", "話", "丂"]) {
        const codepoint = text.codePointAt(0)!;
        known.add(codepoint);
        await db`INSERT INTO character VALUES (${codepoint}, 'sample', ${text})`;
      }
      const kradfile = JSON.parse(readFileSync(new URL("kradfile.json", samples), "utf8")) as KradfileFile;
      // Use a stand-in list for a JIS X 0212 codepoint from the combined archive.
      kradfile.kanji["丂"] = ["一"];
      await ingestJoyo(db, joyo.filter((text) => text === "学" || text === "𠮟"), known);
      await ingestKanjivg(db, xml, known);
      await ingestKradfile(db, kradfile, known);

      expect(await db`
        SELECT c.text, c.source_id, l.level FROM character c
        LEFT JOIN character_level l USING (codepoint)
        WHERE c.text IN ('学', '學', '𠮟') ORDER BY c.codepoint`).toEqual([
        { text: "学", source_id: "sample", level: "jōyō" },
        { text: "學", source_id: "sample", level: null },
        { text: "𠮟", source_id: "joyo", level: "jōyō" },
      ]);
      expect(await db`SELECT text FROM character WHERE text = 'あ'`).toEqual([]);
      const strokes = await db`
        SELECT s.number, g.element FROM character_stroke s
        JOIN character_stroke_group g USING (codepoint, language, source_id)
        WHERE s.group_number = g.number AND s.codepoint = ascii('語') ORDER BY s.number`;
      expect(strokes.slice(7, 10)).toEqual([
        { number: 8, element: "二" }, { number: 9, element: "五" }, { number: 10, element: "五" },
      ]);
      expect(strokes).toHaveLength(14);
      expect(await db`SELECT component FROM character_component WHERE codepoint = ascii('話') ORDER BY position`).toEqual([
        { component: "言" }, { component: "口" }, { component: "舌" },
      ]);
      expect(await db`SELECT component FROM character_component WHERE codepoint = ascii('丂')`).toEqual([]);
      expect(await db`SELECT id, length(sha256)::int AS digits FROM source WHERE id <> 'sample' ORDER BY id`).toEqual([
        { id: "joyo", digits: 64 }, { id: "kanjivg", digits: 64 }, { id: "kradfile", digits: 64 },
      ]);
    });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}, 30_000);
