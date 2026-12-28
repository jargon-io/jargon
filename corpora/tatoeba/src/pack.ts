import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { buildPack, CopyRows, fetchPinned, insertSource, type Db, type PackManifest } from "@jargon/build";
import { lfLines } from "./lines.ts";
import { cc0, license, pin, release } from "./pin.ts";

const sourceId = "tatoeba";
const sentenceColumns = ["id", "source_id", "source_ref", "language", "text", "author", "license"] as const;
const translationColumns = ["source_id", "sentence_id", "translation_id"] as const;

interface SnapshotSentence {
  id: number;
  text: string;
  author?: string | null;
  license?: string | null;
}

interface SnapshotRow extends SnapshotSentence {
  translations: SnapshotSentence[];
}

function contributor(sentence: SnapshotSentence): string | null {
  const author = sentence.author?.trim();
  return author && author !== "\\N" ? author : null;
}

function allowed(sentence: SnapshotSentence): boolean {
  return sentence.license === cc0 || sentence.license === license;
}

export async function ingestTatoeba(db: Db, snapshot: Buffer): Promise<void> {
  await insertSource(db, [
    sourceId, "Tatoeba", "Tatoeba Association", release, "https://tatoeba.org",
    "https://tatoeba.org/en/downloads", pin.sha256, license, "https://creativecommons.org/licenses/by/2.0/fr/",
    "Sentences and translations are from Tatoeba (https://tatoeba.org). Each sentence carries its contributor and license where applicable.",
  ], { language: null, corpus: sourceId });

  const rows = new CopyRows();
  const english = new Set<number>();
  const add = (sentence: SnapshotSentence, language: "ja" | "en") => {
    rows.add("sentence", sentenceColumns, sentence.id, sourceId, String(sentence.id), language,
      sentence.text, contributor(sentence), sentence.license);
  };

  await pipeline(Readable.from([snapshot]), createGunzip(), async (input) => {
    let lineNumber = 0;
    for await (const line of lfLines(input)) {
      lineNumber++;
      if (lineNumber === 1) {
        const meta = JSON.parse(line) as { kind?: string; exported?: string };
        if (meta.kind !== "meta" || meta.exported !== release) {
          throw new Error(`Expected Tatoeba snapshot for ${release}`);
        }
        continue;
      }
      const sentence = JSON.parse(line) as SnapshotRow;
      if (allowed(sentence)) {
        add(sentence, "ja");
        const linked = new Set<number>();
        for (const translation of sentence.translations) {
          if (!allowed(translation) || linked.has(translation.id)) continue;
          linked.add(translation.id);
          if (!english.has(translation.id)) {
            english.add(translation.id);
            add(translation, "en");
          }
          rows.add("translation", translationColumns, sourceId, sentence.id, translation.id);
          rows.add("translation", translationColumns, sourceId, translation.id, sentence.id);
        }
      }
      if (lineNumber % 1000 === 0) await rows.flush(db);
    }
    if (lineNumber < 2) throw new Error("Tatoeba snapshot has no sentence records");
  });
  await rows.flush(db);
}

export async function buildTatoebaPack(
  url: string, output: string, options: { directory?: string; mirror?: string } = {},
): Promise<PackManifest> {
  const snapshot = await fetchPinned(options.mirror ? { ...pin, url: undefined } : pin, options);
  return buildPack(url, output, { id: sourceId, version: release, license, dependencies: [] }, (db) =>
    ingestTatoeba(db, snapshot),
  );
}
