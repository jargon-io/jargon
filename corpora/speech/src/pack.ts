import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import {
  buildPack, CopyRows, copyColumns, fetchPinned, insertSource, packCopySuffix, readCopy, readPackManifest,
  type Db,
} from "@jargon/build";
import { pin, release } from "./pin.ts";

const tatoebaId = "tatoeba";
const cc0 = "CC0-1.0";
const cc0Url = "https://creativecommons.org/publicdomain/zero/1.0/";
const mediaColumns = [
  "id", "source_id", "source_ref", "kind", "url", "file_url", "sha256", "mime", "duration_ms", "peaks",
  "license", "license_url",
] as const;
const linkColumns = ["sentence_id", "media_id", "source_id", "role"] as const;
const derivationColumns = ["source_id", "table_name", "row_key", "input_table", "input_key", "role"] as const;

interface Voice {
  id: string;
  name: string;
  model: string;
  modelName: string;
  settings: Record<string, unknown>;
}

interface RecordingsMeta {
  kind: "meta";
  provider: string;
  voices: Voice[];
  outputFormat: string;
  speakerVersion: string;
  ranAt: string;
}

interface Recording {
  key: string;
  voice: string;
  source: string;
  ref: string;
  language: string;
  text: string;
  sha256: string;
  durationMs: number;
  peaks?: number[];
}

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

async function addVoice(db: Db, voice: Voice, meta: RecordingsMeta) {
  const id = `speech-elevenlabs-${voice.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
  const url = `https://elevenlabs.io/app/voice-library?voiceId=${encodeURIComponent(voice.id)}`;
  await insertSource(db, [
    id, `Spoken sentences, ${voice.name}`, meta.provider, release, url, pin.url, pin.sha256, cc0, cc0Url,
    "Sentences recorded for Jargon with an ElevenLabs voice. A recording of a share-alike sentence keeps the sentence's license.",
  ], {
    kind: "model",
    model: voice.model,
    modelName: `${meta.provider} ${voice.modelName}`,
    provider: meta.provider,
    method: "ElevenLabs text to speech",
    methodVersion: meta.speakerVersion,
    ranAt: meta.ranAt,
    given: "sentence.text and sentence.language",
    parameters: {
      voice: voice.name, voice_id: voice.id, voice_settings: voice.settings, output_format: meta.outputFormat,
    },
  });
  return { id, url };
}

export async function writeSpeechPack(url: string, output: string, tatoeba: string, input: Buffer) {
  const dependency = await readPackManifest(tatoeba);
  const sentenceFile = `sentence${packCopySuffix}`;
  const digest = dependency.files[sentenceFile];
  if (dependency.id !== tatoebaId || !digest || !/^[0-9a-f]{64}$/.test(digest)) {
    throw new Error("Expected a Tatoeba pack with a sentence table");
  }
  const [header, ...lines] = gunzipSync(input).toString("utf8").trimEnd().split("\n");
  const meta = JSON.parse(header!) as RecordingsMeta;
  if (meta.kind !== "meta" || meta.provider !== "ElevenLabs" || meta.outputFormat !== "mp3_44100_64") {
    throw new Error("Expected ElevenLabs MP3 recording metadata");
  }
  const recordings = lines.map((line) => JSON.parse(line) as Recording);
  const candidates = recordings.filter(({ source }) => source === tatoebaId);
  const counts = { linked: 0, outsideCorpus: recordings.length - candidates.length, missing: 0, mismatch: 0 };
  const metadata = {
    id: "speech", version: release, license: cc0, dependencies: [{ id: dependency.id, contentHash: dependency.contentHash }],
  };

  const manifest = await buildPack(url, output, metadata, async (db) => {
    const columns = await copyColumns(db, "sentence");
    await db`CREATE TEMP TABLE speech_sentences (LIKE sentence INCLUDING INDEXES) ON COMMIT DROP`;
    await readCopy(db, "speech_sentences", columns.map(({ sqlName }) => sqlName), join(tatoeba, sentenceFile), digest);
    const [count] = await db<{ rows: number }[]>`SELECT count(*) AS rows FROM speech_sentences`;
    if (Number(count?.rows) !== dependency.rowCounts.sentence) {
      throw new Error("Tatoeba sentence row count differs from the manifest");
    }
    const sentences = await db<Sentence[]>`
      SELECT id, source_ref, language, text, license FROM speech_sentences
      WHERE source_id = ${tatoebaId} AND source_ref = ANY(${candidates.map(({ ref }) => ref)}::text[])`;
    const byRef = new Map(sentences.map((sentence) => [sentence.source_ref, sentence]));
    const voices = new Map<string, { id: string; url: string }>();
    for (const voice of meta.voices) voices.set(voice.id, await addVoice(db, voice, meta));

    const licenses = new Set([cc0]);
    const rows = new CopyRows();
    for (const recording of candidates) {
      const sentence = byRef.get(recording.ref);
      if (!sentence) {
        counts.missing++;
        continue;
      }
      if (sentence.text !== recording.text || sentence.language !== recording.language) {
        counts.mismatch++;
        continue;
      }
      const voice = voices.get(recording.voice);
      if (!voice) throw new Error(`Recording ${recording.ref} names an unknown voice ${recording.voice}`);
      const [license, licenseUrl] = recordingLicense(sentence.license);
      licenses.add(license);
      const id = ++counts.linked;
      rows.add("media", mediaColumns, id, voice.id, recording.key, "audio", voice.url,
        `https://media.jargon.io/${recording.key}.mp3`, recording.sha256, "audio/mpeg", recording.durationMs,
        recording.peaks ? `{${recording.peaks.join(",")}}` : null, license, licenseUrl);
      rows.add("sentence_media", linkColumns, sentence.id, id, voice.id, "speech");
      rows.add("derivation", derivationColumns, voice.id, "media", JSON.stringify([id]), "sentence", JSON.stringify([sentence.id]), "given");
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
