import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { CopyRows, insertSource, type Db } from "@jargon/build";

export const joyo = {
  id: "joyo",
  name: "Jōyō kanji table (常用漢字表)",
  publisher: "Cabinet of Japan; published by the Agency for Cultural Affairs",
  url: "https://www.bunka.go.jp/kokugo_nihongo/sisaku/joho/joho/kijun/naikaku/kanji/index.html",
  version: "Cabinet Notice No. 2 of 2010-11-30",
  file: "joyokanjihyo_20101130.pdf",
  download: "https://www.bunka.go.jp/kokugo_nihongo/sisaku/joho/joho/kijun/naikaku/pdf/joyokanjihyo_20101130.pdf",
  sha256: "d9f28aeb4ce8250dbde07de20ac66cca71805ba09d94e4942c752dffa84d8d42",
  // Article 13(ii) of the Copyright Act of Japan puts a notice a national government agency issues outside copyright.
  license: "LicenseRef-jp-official-notice",
  licenseUrl: "https://www.japaneselawtranslation.go.jp/en/laws/view/4207/en",
  attribution:
    "The jōyō kanji are those of the 常用漢字表 (Cabinet Notice No. 2 of 2010-11-30), published by the Agency for Cultural Affairs. A notice of a national government agency is outside copyright (Copyright Act of Japan, Article 13).",
  /** The scheme of its `character_level` rows, and the one level it has: a kanji with a row is in the set. */
  scheme: "joyo",
  level: "jōyō",
  /** How many kanji the table says it holds. */
  count: 2136,
} as const;

/** Reads the main table (本表) from the checked-in transcription of the pinned PDF. */
export function pinnedJoyo(): string[] {
  const file = new URL("../../joyo/2010-11-30.txt", import.meta.url);
  const bytes = readFileSync(file);
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== "00086080e8a5c72ec8dceccb14388bd785461066ecffb11a144817e975e1ed22") {
    throw new Error(`jōyō transcription: unexpected SHA-256 ${digest}`);
  }
  const kanji = bytes.toString("utf8").trimEnd().split("\n");
  if (kanji.length !== joyo.count || new Set(kanji).size !== joyo.count) {
    throw new Error(`jōyō transcription: expected ${joyo.count} distinct kanji`);
  }
  return kanji;
}

/** Adds main-table membership and any character the dictionary has yet to list. */
export async function ingestJoyo(db: Db, kanji: readonly string[], known: Set<number>): Promise<void> {
  const source = joyo.id;
  await insertSource(db, [
    source, joyo.name, joyo.publisher, joyo.version, joyo.url, joyo.download, joyo.sha256, joyo.license, joyo.licenseUrl, joyo.attribution,
  ], { language: "ja", corpus: null });
  const rows = new CopyRows();
  for (const text of kanji) {
    if (!/^\p{Script=Han}$/u.test(text)) throw new Error(`jōyō table: expected one Han character, got ${JSON.stringify(text)}`);
    const codepoint = text.codePointAt(0)!;
    if (!known.has(codepoint)) {
      rows.add("character", ["codepoint", "source_id", "text"], codepoint, source, text);
      known.add(codepoint);
    }
    rows.add("character_level", ["source_id", "codepoint", "language", "scheme", "level", "rank"],
      source, codepoint, "ja", joyo.scheme, joyo.level, 1);
  }
  await rows.flush(db);
}
