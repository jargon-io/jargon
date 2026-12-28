import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { InvalidMp3Error, mp3DurationMs, mp3Peaks } from "./mp3.ts";
import { audioName, sha256, type AudioFile } from "./recordings.ts";

export interface Attempt {
  maximum: number;
  cost?: number;
}

export function writeAtomic(path: string, data: string | Uint8Array) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temporary, data, { flag: "wx", flush: true });
  renameSync(temporary, path);
}

export class Journal {
  readonly attempts = new Map<string, Attempt>();
  readonly started: string;
  private readonly directory: string;

  constructor(directory: string, fingerprint: string) {
    this.directory = directory;
    const runFile = join(directory, "run.json");
    this.started = new Date().toISOString();
    if (existsSync(runFile)) {
      const state = JSON.parse(readFileSync(runFile, "utf8")) as { fingerprint: string; started: string };
      if (state.fingerprint !== fingerprint) throw new Error("Run inputs differ. Resume with the original inputs or use another directory.");
      this.started = state.started;
    }
    const requests = join(directory, "requests");
    if (!existsSync(requests)) return;
    for (const name of readdirSync(requests)) {
      if (!/^[a-f0-9]{32}\.json$/.test(name)) continue;
      const attempt = JSON.parse(readFileSync(join(requests, name), "utf8")) as Attempt;
      if (!Number.isSafeInteger(attempt.maximum) || attempt.maximum < 0
          || (attempt.cost !== undefined && (!Number.isFinite(attempt.cost) || attempt.cost < 0))) {
        throw new Error(`Invalid journal entry: ${name}`);
      }
      if (attempt.cost !== undefined && attempt.cost > attempt.maximum) {
        throw new Error(`Provider exceeded its quoted maximum for ${name}. Reconcile the charge before continuing.`);
      }
      this.attempts.set(name.slice(0, -5), attempt);
    }
    if (!existsSync(runFile) && this.attempts.size) throw new Error("Request journal has no run metadata");
  }

  static async lock<T>(directory: string, run: () => Promise<T>): Promise<T> {
    mkdirSync(directory, { recursive: true });
    const lock = join(directory, "recording.lock");
    try {
      mkdirSync(lock);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error(`Recording directory is locked: ${lock}`);
      throw error;
    }
    try {
      return await run();
    } finally {
      rmdirSync(lock);
    }
  }

  initialize(fingerprint: string) {
    mkdirSync(join(this.directory, "requests"), { recursive: true });
    mkdirSync(join(this.directory, "audio"), { recursive: true });
    writeAtomic(join(this.directory, "run.json"), JSON.stringify({ fingerprint, started: this.started }));
  }

  save(key: string, attempt: Attempt) {
    writeAtomic(join(this.directory, "requests", `${key}.json`), JSON.stringify(attempt));
    this.attempts.set(key, attempt);
  }

  async audio(key: string): Promise<AudioFile | undefined> {
    const path = join(this.directory, "audio", audioName(key));
    if (!existsSync(path)) return undefined;
    try {
      return await audioInfo(readFileSync(path));
    } catch (error) {
      if (!(error instanceof InvalidMp3Error)) throw error;
      return undefined;
    }
  }

  async saveAudio(key: string, audio: Uint8Array): Promise<AudioFile> {
    writeAtomic(join(this.directory, "audio", audioName(key)), audio);
    return audioInfo(audio);
  }
}

async function audioInfo(audio: Uint8Array): Promise<AudioFile> {
  const durationMs = mp3DurationMs(audio);
  if (!durationMs) throw new InvalidMp3Error("Provider returned audio with no complete MP3 frames");
  return { sha256: sha256(audio), durationMs, bytes: audio.length, peaks: await mp3Peaks(audio) };
}
