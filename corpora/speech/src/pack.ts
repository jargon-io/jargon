import { join } from "node:path";
import {
  buildPack, CopyRows, copyColumns, fetchPinned, insertSource, packCopySuffix, readCopy, readPackManifest,
  type Db,
} from "@jargon/build";
import { mediaBaseUrl } from "@jargon/db";
import { pin, release } from "./pin.ts";
import { audioName, readRecordings, sha256, speechCorpus, type RecordingMeta, type Voice } from "./recordings.ts";

const cc0 = "CC0-1.0";
const cc0Url = "https://creativecommons.org/publicdomain/zero/1.0/";
const mediaColumns = [
  "id", "source_id", "source_ref", "kind", "url", "file_url", "sha256", "mime", "duration_ms", "peaks",
  "license", "license_url",
] as const;
const linkColumns = ["sentence_id", "media_id", "source_id", "role"] as const;
const derivationColumns = ["source_id", "table_name", "row_key", "input_table", "input_key", "role"] as const;

interface Sentence {
  id: number;
  source_ref: string;
  language: string;
  text: string;
  license: string;
}

function recordingLicense(sentenceLicense: string): [string, string] {
  if (!sentenceLicense.includes("-SA-")) return [cc0, cc0Url];
  const match = /^CC-(BY(?:-NC)?-SA)-(\d\.\d)(?:-([A-Z]+))?$/.exec(sentenceLicense);
  if (!match) throw new Error(`No license URL for ${sentenceLicense}`);
  const [, terms, version, jurisdiction] = match;
  return [sentenceLicense,
    `https://creativecommons.org/licenses/${terms!.toLowerCase()}/${version}/${jurisdiction ? `${jurisdiction.toLowerCase()}/` : ""}`];
}

async function addVoice(db: Db, id: string, voice: Voice, meta: RecordingMeta) {
  const url = voice.url ?? (meta.provider === "ElevenLabs"
    ? `https://elevenlabs.io/app/voice-library?voiceId=${encodeURIComponent(voice.id)}` : "");
  await insertSource(db, [
    id, `Spoken sentences, ${voice.name}`, meta.provider, release, url, pin.url, pin.sha256, cc0, cc0Url,
    `Sentences recorded for Jargon with a ${meta.provider} voice. A recording of a share-alike sentence keeps the sentence's license.`,
  ], { language: "ja", corpus: speechCorpus }, {
    kind: "model",
    task: "spoken-sentences",
    model: voice.model,
    modelName: `${meta.provider} ${voice.modelName}`,
    provider: meta.provider,
    method: `${meta.provider} text to speech`,
    methodVersion: meta.speakerVersion,
    ranAt: meta.ranAt,
    given: "sentence.text and sentence.language",
    parameters: {
      voice: voice.name, voice_id: voice.id, voice_settings: voice.settings, output_format: meta.outputFormat,
    },
  });
  return { id, url };
}

function voiceIdentity(voice: Voice, meta: RecordingMeta) {
  return JSON.stringify([meta.provider, meta.outputFormat, meta.speakerVersion,
    voice.id, voice.name, voice.model, voice.modelName, voice.settings, voice.url]);
}

export async function writeSpeechPack(url: string, output: string, tatoeba: string, input: Buffer) {
  const dependency = await readPackManifest(tatoeba);
  const sentenceFile = `sentence${packCopySuffix}`;
  const digest = dependency.files[sentenceFile];
  const explicit = dependency.id === "tatoeba-explicit";
  if ((!explicit && (dependency.id !== speechCorpus || !digest)) || (digest && !/^[0-9a-f]{64}$/.test(digest))) {
    throw new Error("Expected a Tatoeba or Tatoeba explicit pack");
  }
  const sections = readRecordings(input);
  const recordings = sections.flatMap((section) => section.recordings);
  const candidates = recordings.filter(({ source }) => source === speechCorpus);
  const counts = { linked: 0, outsideCorpus: recordings.length - candidates.length, missing: 0, mismatch: 0 };
  const metadata = {
    id: explicit ? "speech-explicit" : "speech", version: release, license: cc0, dependencies: [{ id: dependency.id, contentHash: dependency.contentHash }],
  };

  const manifest = await buildPack(url, output, metadata, async (db) => {
    const columns = await copyColumns(db, "sentence");
    await db`CREATE TEMP TABLE speech_sentences (LIKE sentence INCLUDING INDEXES) ON COMMIT DROP`;
    if (digest) await readCopy(db, "speech_sentences", columns.map(({ sqlName }) => sqlName), join(tatoeba, sentenceFile), digest);
    const [count] = await db<{ rows: number }[]>`SELECT count(*) AS rows FROM speech_sentences`;
    if (Number(count?.rows) !== (dependency.rowCounts.sentence ?? 0)) {
      throw new Error("Tatoeba sentence row count differs from the manifest");
    }
    const sentences = await db<Sentence[]>`
      SELECT id, source_ref, language, text, license FROM speech_sentences
      WHERE source_id = ${speechCorpus} AND source_ref = ANY(${candidates.map(({ ref }) => ref)}::text[])`;
    const byRef = new Map(sentences.map((sentence) => [sentence.source_ref, sentence]));
    const voices = new Map<string, { id: string; url: string }>();
    const sourceIds = new Set<string>();
    const licenses = new Set([cc0]);
    const rows = new CopyRows();
    const media = new Map<string, { digest: string; licenses: Map<string, number> }>();
    const links = new Set<string>();
    let nextMedia = 0;
    for (const { meta, recordings } of sections) {
      const identities = new Map(meta.voices.map((voice) => [voice.id, voiceIdentity(voice, meta)]));
      for (const voice of meta.voices) {
        const identity = identities.get(voice.id)!;
        if (voices.has(identity)) continue;
        const name = `${meta.provider}-${voice.name}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        const base = `${metadata.id}-${name}`;
        const id = meta.provider === "ElevenLabs" && !sourceIds.has(base) ? base : `${base}-${sha256(identity).slice(0, 12)}`;
        sourceIds.add(id);
        voices.set(identity, await addVoice(db, id, voice, meta));
      }
      for (const recording of recordings) {
        if (recording.source !== speechCorpus) continue;
        const sentence = byRef.get(recording.ref);
        if (!sentence) {
          counts.missing++;
          continue;
        }
        if (sentence.text !== recording.text || sentence.language !== recording.language) {
          counts.mismatch++;
          continue;
        }
        const voice = voices.get(identities.get(recording.voice)!)!;
        const [license, licenseUrl] = recordingLicense(sentence.license);
        licenses.add(license);
        const key = `${voice.id}/${recording.key}`;
        let object = media.get(key);
        if (object && object.digest !== recording.sha256) throw new Error(`Conflicting bytes for ${recording.key}`);
        let id = object?.licenses.get(license);
        if (id === undefined) {
          id = ++nextMedia;
          const ref = object ? `${recording.key}/${license}` : recording.key;
          rows.add("media", mediaColumns, id, voice.id, ref, "audio", voice.url,
            `${mediaBaseUrl}/${audioName(recording.key)}`, recording.sha256, "audio/mpeg", recording.durationMs,
            recording.peaks ? `{${recording.peaks.join(",")}}` : null, license, licenseUrl);
          object ??= { digest: recording.sha256, licenses: new Map() };
          object.licenses.set(license, id);
          media.set(key, object);
        }
        const link = `${sentence.id}/${id}`;
        if (links.has(link)) continue;
        links.add(link);
        counts.linked++;
        rows.add("sentence_media", linkColumns, sentence.id, id, voice.id, "speech");
        rows.add("derivation", derivationColumns, voice.id, "media", JSON.stringify([id]), "sentence", JSON.stringify([sentence.id]), "given");
      }
    }
    await rows.flush(db);
    metadata.license = [...licenses].sort().join(" AND ");
  });
  return { manifest, counts };
}

export async function buildSpeechPack(
  url: string, output: string, tatoeba: string, options: { directory?: string; mirror?: string } = {},
) {
  const recordings = await fetchPinned(options.mirror ? { ...pin, url: undefined } : pin, options);
  return writeSpeechPack(url, output, tatoeba, recordings);
}
