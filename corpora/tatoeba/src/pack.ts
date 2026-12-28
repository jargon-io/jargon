import { buildPack, CopyRows, fetchPinned, insertSource, type Db, type PackManifest } from "@jargon/build";
import review from "../moderation/review.json" with { type: "json" };
import { cc0, license, pin, release } from "./pin.ts";
import { isReviewCandidate } from "./screening.ts";
import { allowed, snapshotRows, type SnapshotSentence } from "./snapshot-rows.ts";

const sourceId = "tatoeba";
export const explicitPackId = "tatoeba-explicit";
const classification = "tatoeba-explicit-review";
const explicitTag = "sexually-explicit";
const sentenceColumns = ["id", "source_id", "source_ref", "language", "text", "author", "license"] as const;
const translationColumns = ["source_id", "sentence_id", "translation_id"] as const;

interface Partition {
  marked: ReadonlySet<number>;
  defaultEnglish: ReadonlySet<number>;
}

function contributor(sentence: SnapshotSentence): string | null {
  const author = sentence.author?.trim();
  return author && author !== "\\N" ? author : null;
}

export async function partitionTatoeba(
  snapshot: Buffer, marked: ReadonlySet<number>, reviewed?: ReadonlySet<number>,
): Promise<Partition> {
  const defaultEnglish = new Set<number>();
  const missing = new Set(reviewed ?? marked);
  const check = (sentence: SnapshotSentence) => {
    const { id, text } = sentence;
    if (reviewed && !reviewed.has(id) && isReviewCandidate(text)) {
      throw new Error(`Tatoeba sentence ${id} needs an explicit-content verdict`);
    }
    missing.delete(id);
  };
  for await (const sentence of snapshotRows(snapshot, release)) {
    if (!allowed(sentence)) continue;
    check(sentence);
    for (const translation of sentence.translations) {
      if (!allowed(translation)) continue;
      check(translation);
      if (!marked.has(sentence.id) && !marked.has(translation.id)) defaultEnglish.add(translation.id);
    }
  }
  if (missing.size) throw new Error(`Reviewed Tatoeba IDs absent from licensed snapshot: ${[...missing].join(", ")}`);
  return { marked, defaultEnglish };
}

export async function ingestTatoeba(
  db: Db, snapshot: Buffer, { marked, defaultEnglish }: Partition, explicit = false,
): Promise<void> {
  if (explicit) {
    const url = "https://github.com/jargon-io/jargon/tree/main/corpora/tatoeba/moderation";
    await insertSource(db, [
      classification, "Tatoeba explicit sentence review", "Jargon", release, url, url,
      pin.sha256, cc0, "https://creativecommons.org/publicdomain/zero/1.0/",
      "Sentence classifications by Jargon for this Tatoeba snapshot.",
    ], { language: null, corpus: sourceId }, {
      kind: "model",
      model: review.model,
      modelName: review.model,
      provider: review.provider,
      task: "explicit-sentence-classification",
      method: "Bilingual word-list screening and contextual classification",
      methodVersion: "1",
      ranAt: review.date,
      given: "Japanese sentences and English translations selected by the candidate screen.",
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
  for await (const sentence of snapshotRows(snapshot, release)) {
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
  const { explicit, reviewed, model, provider, date, snapshotSha256 } = review;
  const reviewedIds = new Set(reviewed);
  const invalidIds = (ids: number[]) => ids.some((id, index) => !Number.isSafeInteger(id) || id <= (ids[index - 1] ?? 0));
  if (snapshotSha256 !== pin.sha256 || !model || !provider || !Number.isFinite(Date.parse(date)) ||
      invalidIds(reviewed) || invalidIds(explicit) || explicit.some((id) => !reviewedIds.has(id))) {
    throw new Error("A valid sentence review for the pinned Tatoeba snapshot is required");
  }
  const snapshot = await fetchPinned(options.mirror ? { ...pin, url: undefined } : pin, options);
  const partition = await partitionTatoeba(snapshot, new Set(explicit), reviewedIds);
  const base = await buildPack(url, output, { id: sourceId, version: release, license, dependencies: [] }, (db) =>
    ingestTatoeba(db, snapshot, partition),
  );
  if (options.explicitOutput) {
    await buildPack(url, options.explicitOutput, {
      id: explicitPackId, version: release, license, dependencies: [{ id: base.id, contentHash: base.contentHash }],
    }, (db) => ingestTatoeba(db, snapshot, partition, true));
  }
  return base;
}
