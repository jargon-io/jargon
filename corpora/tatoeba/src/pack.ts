import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { buildPack, CopyRows, fetchPinned, insertSource, type Db, type PackManifest } from "@jargon/build";
import review from "../moderation/review.json" with { type: "json" };
import { lfLines } from "./lines.ts";
import { cc0, license, pin, release } from "./pin.ts";

const sourceId = "tatoeba";
const classification = "tatoeba-explicit-review";
const explicitTag = "sexually-explicit";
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

function allowed(sentence: SnapshotSentence): boolean {
  return sentence.license === cc0 || sentence.license === license;
}

async function* snapshotRows(snapshot: Buffer): AsyncGenerator<SnapshotRow> {
  let lineNumber = 0;
  for await (const line of lfLines(Readable.from([snapshot]).compose(createGunzip()))) {
    if (lineNumber++ === 0) {
      const meta = JSON.parse(line) as { kind?: string; exported?: string };
      if (meta.kind !== "meta" || meta.exported !== release) {
        throw new Error(`Expected Tatoeba snapshot for ${release}`);
      }
    } else {
      yield JSON.parse(line) as SnapshotRow;
    }
  }
  if (lineNumber < 2) throw new Error("Tatoeba snapshot has no sentence records");
}

interface Partition {
  marked: ReadonlySet<number>;
  defaultEnglish: ReadonlySet<number>;
}

function contributor(sentence: SnapshotSentence): string | null {
  const author = sentence.author?.trim();
  return author && author !== "\\N" ? author : null;
}

export async function partitionTatoeba(snapshot: Buffer, marked: ReadonlySet<number>): Promise<Partition> {
  const defaultEnglish = new Set<number>();
  for await (const sentence of snapshotRows(snapshot)) {
    if (!allowed(sentence) || marked.has(sentence.id)) continue;
    for (const translation of sentence.translations) {
      if (allowed(translation) && !marked.has(translation.id)) defaultEnglish.add(translation.id);
    }
  }
  return { marked, defaultEnglish };
}

export async function ingestTatoeba(
  db: Db, snapshot: Buffer, { marked, defaultEnglish }: Partition, explicit = false,
): Promise<void> {
  if (explicit) {
    const url = "https://github.com/jargon-io/jargon/blob/main/corpora/tatoeba/moderation/review.json";
    const digest = createHash("sha256").update(readFileSync(new URL("../moderation/review.json", import.meta.url))).digest("hex");
    await insertSource(db, [
      classification, "Tatoeba explicit sentence review", "Jargon", release, url, url,
      digest, cc0, "https://creativecommons.org/publicdomain/zero/1.0/",
      "Sentence classifications by Jargon for this Tatoeba snapshot.",
    ], { language: null, corpus: sourceId }, {
      kind: "model",
      model: review.model,
      modelName: review.model,
      provider: review.provider,
      task: "explicit-sentence-classification",
      method: "Contextual classification",
      methodVersion: "1",
      ranAt: review.date,
      given: "Japanese sentences and English translations.",
    });
    await db`INSERT INTO tag (source_id, code, description)
      VALUES (${classification}, ${explicitTag}, 'Sexually explicit sentence')`;
  } else {
    await insertSource(db, [
      sourceId, "Tatoeba", "Tatoeba Association", release, "https://tatoeba.org",
      "https://tatoeba.org/en/downloads", pin.sha256, license, "https://creativecommons.org/licenses/by/2.0/fr/",
      "Sentences and translations are from Tatoeba (https://tatoeba.org). Each sentence carries its contributor and license where applicable.",
    ], { language: null, corpus: sourceId });
  }

  const rows = new CopyRows();
  const english = new Set<number>();
  const add = (sentence: SnapshotSentence, language: "ja" | "en") => {
    rows.add("sentence", sentenceColumns, sentence.id, sourceId, String(sentence.id), language,
      sentence.text, contributor(sentence), sentence.license);
    if (marked.has(sentence.id)) {
      rows.add("sentence_tag", ["source_id", "sentence_id", "tag"], classification, sentence.id, explicitTag);
    }
  };

  let visited = 0;
  for await (const sentence of snapshotRows(snapshot)) {
    if (!allowed(sentence)) continue;
    const japaneseIsExplicit = marked.has(sentence.id);
    if (japaneseIsExplicit === explicit) add(sentence, "ja");
    const linked = new Set<number>();
    for (const translation of sentence.translations) {
      if (!allowed(translation) || linked.has(translation.id)) continue;
      linked.add(translation.id);
      const englishIsOptional = !defaultEnglish.has(translation.id);
      if (englishIsOptional === explicit && !english.has(translation.id)) {
        english.add(translation.id);
        add(translation, "en");
      }
      // Cross-pack links live with the optional endpoint. Shared clean translations stay in the base pack.
      if ((japaneseIsExplicit || englishIsOptional) !== explicit) continue;
      rows.add("translation", translationColumns, sourceId, sentence.id, translation.id);
      rows.add("translation", translationColumns, sourceId, translation.id, sentence.id);
    }
    if (++visited % 1000 === 0) await rows.flush(db);
  }
  await rows.flush(db);
}

export async function buildTatoebaPack(
  url: string, output: string, options: { directory?: string; mirror?: string; explicitOutput?: string } = {},
): Promise<PackManifest> {
  if (review.snapshotSha256 !== pin.sha256) {
    throw new Error("A sentence review for the pinned Tatoeba snapshot is required");
  }
  const snapshot = await fetchPinned(options.mirror ? { ...pin, url: undefined } : pin, options);
  const partition = await partitionTatoeba(snapshot, new Set(review.explicit));
  const base = await buildPack(url, output, { id: sourceId, version: release, license, dependencies: [] }, (db) =>
    ingestTatoeba(db, snapshot, partition),
  );
  if (options.explicitOutput) {
    await buildPack(url, options.explicitOutput, {
      id: "tatoeba-explicit", version: release, license, dependencies: [{ id: base.id, contentHash: base.contentHash }],
    }, (db) => ingestTatoeba(db, snapshot, partition, true));
  }
  return base;
}
