import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

export interface Voice {
  id: string;
  name: string;
  model: string;
  modelName: string;
  settings: Record<string, unknown>;
  speaker?: "female" | "male";
  url?: string;
}

export interface RecordingMeta {
  kind: "meta";
  provider: string;
  voices: readonly Voice[];
  outputFormat: string;
  speakerVersion: string;
  ranAt: string;
}

export interface AudioFile {
  sha256: string;
  bytes: number;
  durationMs: number;
  peaks?: number[];
}

export interface Recording extends AudioFile {
  key: string;
  voice: string;
  source: string;
  ref: string;
  language: string;
  text: string;
  characters?: number | null;
}

export interface RecordingSection {
  meta: RecordingMeta;
  recordings: Recording[];
}

export const speechCorpus = "tatoeba";
export const sha256 = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export function speechKey(language: string, text: string, voice: Pick<Voice, "id" | "model" | "settings">, outputFormat: string): string {
  return sha256(JSON.stringify([language, text, voice.model, voice.id, voice.settings, outputFormat])).slice(0, 32);
}

export function audioName(key: string): string {
  if (!/^[a-f0-9]{32}$/.test(key)) throw new Error(`Invalid recording key: ${key}`);
  return `${key}.mp3`;
}

export function checkMeta(meta: RecordingMeta) {
  const voices = meta.voices;
  if (meta.kind !== "meta" || !meta.provider || !meta.speakerVersion || !Number.isFinite(Date.parse(meta.ranAt))
      || !/^mp3(?:_|$)/.test(meta.outputFormat) || !Array.isArray(voices) || !voices.length
      || new Set(voices.map((voice) => voice.id)).size !== voices.length
      || voices.some((voice) => !voice.id || !voice.name || !voice.model || !voice.modelName
        || !voice.settings || typeof voice.settings !== "object" || Array.isArray(voice.settings)
        || (voice.speaker !== undefined && voice.speaker !== "female" && voice.speaker !== "male")
        || (voice.url !== undefined && !/^https?:\/\//.test(voice.url)))) {
    throw new Error("Invalid MP3 recording metadata");
  }
}

/** A file begins with metadata. Further sections can describe recordings made with other providers. */
export function readRecordings(input: Buffer): RecordingSection[] {
  const sections: RecordingSection[] = [];
  let section: RecordingSection | undefined;
  for (const line of gunzipSync(input).toString("utf8").trimEnd().split("\n")) {
    const row = JSON.parse(line) as RecordingMeta | Recording;
    if ("kind" in row && row.kind === "meta") {
      checkMeta(row);
      section = { meta: row, recordings: [] };
      sections.push(section);
      continue;
    }
    if (!section) throw new Error("Recordings file must start with metadata");
    const recording = row as Recording;
    audioName(recording.key);
    if (!/^[a-f0-9]{64}$/.test(recording.sha256) || !Number.isSafeInteger(recording.durationMs)
        || recording.durationMs <= 0 || !section.meta.voices.some(({ id }) => id === recording.voice)) {
      throw new Error(`Invalid recording for ${recording.source}/${recording.ref}`);
    }
    section.recordings.push(recording);
  }
  return sections;
}

export function encodeRecordings(sections: readonly RecordingSection[]): Buffer {
  return gzipSync(sections.flatMap(({ meta, recordings }) => [meta, ...recordings])
    .map((row) => JSON.stringify(row)).join("\n") + "\n");
}
