import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { createGunzip, gunzipSync } from "node:zlib";
import { lfLines, buildPack, CopyRows, fetchPinned, insertSource, type Db, type PackManifest, type SourcePin } from "@jargon/build";
import review from "../moderation/review.json" with { type: "json" };
import { cc0, checkPin, checkRelease, license, pin, release, sources, tagsPin, tagsRelease } from "./pin.ts";

const sourceId = "tatoeba";
const classification = "tatoeba-explicit-review";
const explicitTag = "sexually-explicit";
const tagsId = "tatoeba-tags";
const mapId = "tatoeba-usage-map";
const checkId = "tatoeba-usage-check";
const tagColumns = ["source_id", "sentence_id", "tag"] as const;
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

/** Each Japanese sentence's Tatoeba tags, and the tags whose label every judge of the check found not to fit. */
export interface Labels {
  tags: ReadonlyMap<number, readonly string[]>;
  /** Each tagged sentence's text as the tag list has it. */
  texts: ReadonlyMap<number, string>;
  hidden: ReadonlyMap<number, ReadonlySet<string>>;
}

interface TagMapping {
  tag: string;
  varieties?: string[];
  register?: string;
  currency?: string;
  attitude?: string;
}

interface Variety {
  code: string;
  kind: "place" | "group";
  place?: string;
  name: string;
}

interface CheckRow {
  sentence: number;
  textSha256: string;
  tag: string;
  answers: { model: string; verdict: string }[];
}

function jsonLines<T>(gz: Buffer, what: string): [Record<string, unknown>, T[]] {
  const [first, ...rest] = gunzipSync(gz).toString("utf8").split("\n").filter(Boolean);
  const meta = JSON.parse(first ?? "{}") as Record<string, unknown>;
  if (meta.kind !== "meta") throw new Error(`${what}: the first line is not the meta line`);
  return [meta, rest.map((line) => JSON.parse(line) as T)];
}

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

/**
 * Reads the tag list and the check's answers, both made from the pinned snapshot. A label is hidden when every judge
 * the check names answered it and each said it does not fit.
 */
export function readLabels(tagsFile: Buffer, checkFile: Buffer): Labels {
  const [tagsMeta, tagged] = jsonLines<{ sentence: number; language: string; text: string; tags: string[] }>(tagsFile, "Tatoeba tags");
  if ((tagsMeta.snapshot as { sha256?: string } | undefined)?.sha256 !== pin.sha256) {
    throw new Error("The Tatoeba tag list was made from another snapshot");
  }
  const tags = new Map<number, string[]>();
  const texts = new Map<number, string>();
  for (const row of tagged) {
    if (row.language !== "ja") continue;
    if (tags.has(row.sentence)) throw new Error(`Tatoeba tags: sentence ${row.sentence} is listed twice`);
    tags.set(row.sentence, [...new Set(row.tags)]);
    texts.set(row.sentence, row.text);
  }

  const [checkMeta, answered] = jsonLines<CheckRow>(checkFile, "Usage check");
  if ((checkMeta.snapshot as { sha256?: string } | undefined)?.sha256 !== pin.sha256) {
    throw new Error("The usage check was made from another snapshot");
  }
  const judges = checkMeta.judges;
  if (!Array.isArray(judges) || judges.length === 0 || new Set(judges).size !== judges.length || judges.some((j) => typeof j !== "string")) {
    throw new Error("Usage check: the meta line names no judges, or one twice");
  }
  const hidden = new Map<number, Set<string>>();
  const seen = new Set<string>();
  for (const row of answered) {
    const text = texts.get(row.sentence);
    if (text === undefined || sha256(text) !== row.textSha256 || !tags.get(row.sentence)!.includes(row.tag)) {
      throw new Error(`Usage check: sentence ${row.sentence} doesn't read or carry ${row.tag} as the tag list has it`);
    }
    const key = JSON.stringify([row.sentence, row.tag]);
    if (seen.has(key)) throw new Error(`Usage check: sentence ${row.sentence} has ${row.tag} twice`);
    seen.add(key);
    const verdicts = new Map<string, string>();
    for (const { model, verdict } of row.answers) {
      if (verdicts.has(model)) throw new Error(`Usage check: ${model} answers sentence ${row.sentence}'s ${row.tag} twice`);
      verdicts.set(model, verdict);
    }
    if (judges.every((judge) => verdicts.get(judge) === "does not fit")) {
      hidden.set(row.sentence, (hidden.get(row.sentence) ?? new Set()).add(row.tag));
    }
  }
  return { tags, texts, hidden };
}

const usageFile = (name: string) => new URL(`../usage/${name}`, import.meta.url);
const readJsonLines = <T>(name: string) =>
  readFileSync(usageFile(name), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as T);

/**
 * Writes the sources of the tags, their mapping and the check, a `tag` row for each tag on a Japanese sentence, and
 * `tag_usage` for each of those the mapping lists. A hidden label's tag is a `tag` row of the check.
 */
async function ingestLabelSources(db: Db, { tags, hidden }: Labels): Promise<void> {
  await insertSource(db, [
    tagsId, "Tatoeba tags", "Tatoeba Association", tagsRelease, "https://tatoeba.org",
    tagsPin.url, tagsPin.sha256, license, "https://creativecommons.org/licenses/by/2.0/fr/",
    "Tags on Tatoeba's sentences (https://tatoeba.org) by its contributors.",
  ], { language: "ja", corpus: sourceId });

  const mappings = readJsonLines<TagMapping>("tags.jsonl");
  const varieties = readJsonLines<Variety>("varieties.jsonl");
  const varietyIds = new Map(varieties.map((v, i) => [v.code, i + 1]));
  if (varietyIds.size !== varieties.length) throw new Error("usage/varieties.jsonl lists a variety twice");
  if (new Set(mappings.map((m) => m.tag)).size !== mappings.length) throw new Error("usage/tags.jsonl lists a tag twice");
  for (const m of mappings) {
    for (const v of m.varieties ?? []) if (!varietyIds.has(v)) throw new Error(`${m.tag}: no variety ${v}`);
    if (new Set(m.varieties).size !== (m.varieties?.length ?? 0)) throw new Error(`${m.tag}: a variety listed twice`);
  }
  const mapUrl = "https://github.com/jargon-io/jargon/tree/main/corpora/tatoeba/usage";
  const mapDigest = sha256(Buffer.concat(["tags.jsonl", "varieties.jsonl"].map((name) => readFileSync(usageFile(name)))));
  await insertSource(db, [
    mapId, "Tatoeba tag usage", "Jargon", release, mapUrl, mapUrl, mapDigest, cc0,
    "https://creativecommons.org/publicdomain/zero/1.0/", "What each Tatoeba tag says of where, how and when a sentence is used.",
  ], { language: "ja", corpus: sourceId }, {
    kind: "rule",
    task: "tag-usage",
    method: "corpora/tatoeba/usage/tags.jsonl",
    methodVersion: "1",
    given: "Each Tatoeba tag on a Japanese sentence (tag)",
  });
  await insertSource(db, [
    checkId, "Tatoeba usage label check", "Jargon", checkRelease, checkPin.url, checkPin.url, checkPin.sha256, cc0,
    "https://creativecommons.org/publicdomain/zero/1.0/",
    "Language models' answers to whether a Tatoeba tag's label fits its sentence. No person has checked them.",
  ], { language: "ja", corpus: sourceId }, {
    kind: "rule",
    task: "usage-label-check",
    method: "corpora/tatoeba/src/pack.ts",
    methodVersion: "1",
    given: "Each judge's answer in the pinned check to whether a mapped tag's label fits its sentence (sentence_tag, sentence.text)",
  });

  const present = new Set([...tags.values()].flat());
  const checked = new Set([...hidden.values()].flatMap((set) => [...set]));
  const rows = new CopyRows();
  for (const code of [...present].sort()) rows.add("tag", ["source_id", "code", "description"], tagsId, code, code);
  for (const code of [...checked].sort()) {
    rows.add("tag", ["source_id", "code", "description"], checkId, code, `${code}, a label every judge found not to fit its sentence`);
  }
  for (const [i, v] of varieties.entries()) {
    rows.add("variety", ["id", "source_id", "language", "code", "kind", "place", "parent_id"], i + 1, mapId, "ja", v.code, v.kind, v.place ?? null, null);
    rows.add("variety_name", ["source_id", "variety_id", "language", "name"], mapId, i + 1, "en", v.name);
  }
  let usageId = 0;
  for (const m of mappings) {
    if (!present.has(m.tag)) continue;
    for (const variety of m.varieties?.length ? m.varieties : [null]) {
      const varietyId = variety === null ? null : varietyIds.get(variety)!;
      rows.add("tag_usage", ["id", "source_id", "tag_source_id", "tag", "variety_id", "register", "currency", "attitude"],
        ++usageId, mapId, tagsId, m.tag, varietyId, m.register ?? null, m.currency ?? null, m.attitude ?? null);
    }
  }
  await rows.flush(db);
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
  db: Db, snapshot: Buffer, { marked, defaultEnglish }: Partition, labels: Labels, explicit = false,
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
      given: review.given,
    });
    await db`INSERT INTO tag (source_id, code, description)
      VALUES (${classification}, ${explicitTag}, 'Sexually explicit sentence')`;
  } else {
    await insertSource(db, [
      sourceId, "Tatoeba", "Tatoeba Association", release, "https://tatoeba.org",
      "https://tatoeba.org/en/downloads", pin.sha256, license, "https://creativecommons.org/licenses/by/2.0/fr/",
      "Sentences and translations are from Tatoeba (https://tatoeba.org). Each sentence carries its contributor and license where applicable.",
    ], { language: null, corpus: sourceId });
    await ingestLabelSources(db, labels);
  }

  const rows = new CopyRows();
  const english = new Set<number>();
  const add = (sentence: SnapshotSentence, language: "ja" | "en") => {
    rows.add("sentence", sentenceColumns, sentence.id, sourceId, String(sentence.id), language,
      sentence.text, contributor(sentence), sentence.license);
    if (marked.has(sentence.id)) rows.add("sentence_tag", tagColumns, classification, sentence.id, explicitTag);
    if (language !== "ja" || !labels.tags.has(sentence.id)) return;
    if (labels.texts.get(sentence.id) !== sentence.text) throw new Error(`Tatoeba tags: sentence ${sentence.id} reads otherwise in the snapshot`);
    const hidden = labels.hidden.get(sentence.id);
    for (const tag of labels.tags.get(sentence.id) ?? []) {
      rows.add("sentence_tag", tagColumns, hidden?.has(tag) ? checkId : tagsId, sentence.id, tag);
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
  const pinned = (source: SourcePin) => fetchPinned(options.mirror ? { ...source, url: undefined } : source, options);
  const [snapshot, tagsFile, checkFile] = await Promise.all(sources.map(pinned)) as [Buffer, Buffer, Buffer];
  const labels = readLabels(tagsFile, checkFile);
  const partition = await partitionTatoeba(snapshot, new Set(review.explicit));
  const base = await buildPack(url, output, { id: sourceId, version: release, license, dependencies: [] }, (db) =>
    ingestTatoeba(db, snapshot, partition, labels),
  );
  if (options.explicitOutput) {
    await buildPack(url, options.explicitOutput, {
      id: "tatoeba-explicit", version: release, license, dependencies: [{ id: base.id, contentHash: base.contentHash }],
    }, (db) => ingestTatoeba(db, snapshot, partition, labels, true));
  }
  return base;
}
