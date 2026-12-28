import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { slowSpeechName, slowSpeechRates, type SlowSpeechRate } from "@jargon/db";
import { audioName, sha256, type RecordingSection } from "./recordings.ts";

const run = promisify(execFile);
const timeout = 60_000;

export interface Bucket {
  has(name: string): Promise<boolean>;
  putIfMissing(name: string, file: string): Promise<boolean>;
}

export function s3Bucket(bucket: string, endpoint?: string): Bucket {
  const call = (command: string, name: string, options: string[] = []) => run("aws", [
    "s3api", command, "--bucket", bucket, "--key", name, "--output", "json", "--no-cli-pager",
    ...(endpoint ? ["--endpoint-url", endpoint] : []), ...options,
  ], { timeout });
  const errorText = (error: unknown) => (error as { stderr?: string }).stderr ?? "";
  return {
    async has(name) {
      try {
        const { stdout } = await call("head-object", name);
        const { ContentLength } = JSON.parse(stdout) as { ContentLength: number };
        if (!ContentLength) throw new Error(`Bucket object is empty: ${name}`);
        return true;
      } catch (error) {
        if (/\((404|NotFound|NoSuchKey)\)/.test(errorText(error))) return false;
        throw error;
      }
    },
    async putIfMissing(name, file) {
      try {
        await call("put-object", name, ["--body", file, "--content-type", "audio/mpeg",
          "--cache-control", "public, max-age=31536000, immutable", "--if-none-match", "*"]);
        return true;
      } catch (error) {
        if (/\((412|PreconditionFailed)\)/.test(errorText(error))) return false;
        throw error;
      }
    },
  };
}

async function renderSlow(original: string, rate: SlowSpeechRate, directory: string): Promise<string> {
  const decoded = join(directory, "original.wav");
  const stretched = join(directory, "stretched.wav");
  const output = join(directory, "slow.mp3");
  const ffmpeg = ["-nostdin", "-v", "error", "-y"];
  await run("ffmpeg", [...ffmpeg, "-i", original, "-map", "0:a:0", "-c:a", "pcm_f32le", decoded], { timeout });
  await run("rubberband", ["-q", "-3", "--tempo", String(rate), decoded, stretched], { timeout });
  await run("ffmpeg", [...ffmpeg, "-i", stretched, "-c:a", "libmp3lame", "-q:a", "5", output], { timeout });
  return output;
}

export async function uploadRecordings(sections: readonly RecordingSection[], audio: string, bucket: Bucket, render = renderSlow) {
  const digests = new Map<string, string>();
  for (const { recordings } of sections) {
    for (const recording of recordings) {
      const name = audioName(recording.key);
      const digest = digests.get(name);
      if (digest && digest !== recording.sha256) throw new Error(`Conflicting digests for ${name}`);
      digests.set(name, recording.sha256);
    }
  }
  const names = (await readdir(audio, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && /^[a-f0-9]{32}\.mp3$/.test(entry.name)).map(({ name }) => name).sort();
  const directory = await mkdtemp(join(tmpdir(), "jargon-speech-"));
  let uploaded = 0;
  let skipped = 0;
  try {
    for (const name of names) {
      const bytes = await readFile(join(audio, name));
      if (sha256(bytes) !== digests.get(name)) throw new Error(`${name} is absent from the manifest or has different bytes`);
      const original = join(directory, "original.mp3");
      await writeFile(original, bytes);
      if (await bucket.has(name) || !await bucket.putIfMissing(name, original)) skipped++;
      else uploaded++;
      for (const rate of slowSpeechRates) {
        const variant = slowSpeechName(name, rate);
        if (await bucket.has(variant)) {
          skipped++;
          continue;
        }
        const file = await render(original, rate, directory);
        if (!(await readFile(file)).length) throw new Error(`Rendering produced an empty file: ${variant}`);
        if (await bucket.putIfMissing(variant, file)) uploaded++;
        else skipped++;
      }
    }
    return { originals: names.length, uploaded, skipped };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
