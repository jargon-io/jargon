import { CopyRows, type Db } from "@jargon/build";
import { pins, recordDictionary } from "./pins.ts";

export interface Kanjidic2File {
  dictDate: string;
  characters: Kanjidic2Character[];
}

interface Kanjidic2Character {
  literal: string;
  codepoints: { type: string; value: string }[];
  misc: {
    grade: number | null;
    jlptLevel: number | null;
    variants?: { type: string; value: string }[];
  };
  readingMeaning: {
    groups: {
      readings: { type: string; value: string }[];
      meanings: { lang: string; value: string }[];
    }[];
    nanori: string[];
  } | null;
}

const readingTypes = { ja_on: "on", ja_kun: "kun" } as const;
const readingTags = {
  on: "on reading (on'yomi), from the Chinese reading, in katakana",
  kun: "kun reading (kun'yomi), in hiragana; okurigana after a '.', affixes marked with '-'",
  nanori: "reading used only in names (nanori)",
};
const gradeRanks = new Map([[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [8, 7], [9, 8], [10, 9]]);
const jisCodes = new Set(["jis208", "jis212", "jis213"]);

export async function ingestKanjidic2(db: Db, file: Kanjidic2File): Promise<Set<number>> {
  const source = pins.kanjidic2.id;
  await recordDictionary(db, pins.kanjidic2, file.dictDate);
  const rows = new CopyRows();
  for (const [code, description] of Object.entries(readingTags)) {
    rows.add("tag", ["source_id", "code", "description"], source, code, description);
  }
  rows.add("character_variant_type", ["source_id", "type", "inverse", "script", "description"],
    source, "variant", "variant", null, "Another form of the character, such as an older or simplified form.");

  const byCode = new Map<string, number>();
  const characters = new Set<number>();
  for (const { literal, codepoints } of file.characters) {
    const codepoint = literal.codePointAt(0);
    if (codepoint === undefined || String.fromCodePoint(codepoint) !== literal) {
      throw new Error(`KANJIDIC2: expected one codepoint per character, got ${JSON.stringify(literal)}`);
    }
    characters.add(codepoint);
    rows.add("character", ["codepoint", "source_id", "text"], codepoint, source, literal);
    for (const code of codepoints) byCode.set(`${code.type} ${code.value}`, codepoint);
  }

  for (const { literal, misc, readingMeaning } of file.characters) {
    const codepoint = literal.codePointAt(0)!;
    const groups = readingMeaning?.groups ?? [];
    if (groups.length > 1) throw new Error(`KANJIDIC2 ${literal}: the schema cannot represent multiple reading-meaning groups`);
    const group = groups[0];
    for (const [key, type] of Object.entries(readingTypes)) {
      const texts = new Set(group?.readings.filter((reading) => reading.type === key).map((reading) => reading.value));
      let position = 0;
      for (const text of texts) {
        rows.add("character_reading", ["source_id", "codepoint", "language", "type", "position", "system", "text"],
          source, codepoint, "ja", type, position++, "kana", text);
      }
    }
    [...new Set(readingMeaning?.nanori)].forEach((text, position) => {
      rows.add("character_reading", ["source_id", "codepoint", "language", "type", "position", "system", "text"],
        source, codepoint, "ja", "nanori", position, "kana", text);
    });
    const meanings = new Set(group?.meanings.filter((meaning) => meaning.lang === "en").map((meaning) => meaning.value));
    [...meanings].forEach((text, position) => {
      rows.add("character_meaning", ["source_id", "codepoint", "language", "position", "gloss_language", "text"],
        source, codepoint, "ja", position, "en", text);
    });

    if (misc.grade !== null) {
      const rank = gradeRanks.get(misc.grade);
      if (rank === undefined) throw new Error(`KANJIDIC2 ${literal}: unknown grade ${misc.grade}`);
      rows.add("character_level", ["source_id", "codepoint", "language", "scheme", "level", "rank"],
        source, codepoint, "ja", "grade", String(misc.grade), rank);
    }
    if (misc.jlptLevel !== null) {
      if (misc.jlptLevel < 1 || misc.jlptLevel > 4) throw new Error(`KANJIDIC2 ${literal}: unknown JLPT level ${misc.jlptLevel}`);
      rows.add("character_level", ["source_id", "codepoint", "language", "scheme", "level", "rank"],
        source, codepoint, "ja", "jlpt-pre2010", String(misc.jlptLevel), 5 - misc.jlptLevel);
    }

    // Only JIS and Unicode codes identify characters. Dictionary references and §8 fields are excluded.
    const targets = new Set<number>();
    for (const variant of misc.variants ?? []) {
      const target = variant.type === "ucs" ? Number.parseInt(variant.value, 16)
        : jisCodes.has(variant.type) ? byCode.get(`${variant.type} ${variant.value}`) : undefined;
      if (target !== undefined && target !== codepoint && characters.has(target)) targets.add(target);
    }
    for (const target of targets) {
      rows.add("character_variant", ["source_id", "codepoint", "variant_codepoint", "type"], source, codepoint, target, "variant");
    }
  }
  await rows.flush(db);
  return characters;
}
