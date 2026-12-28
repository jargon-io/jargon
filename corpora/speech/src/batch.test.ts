import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RecordingSentence } from "@jargon/db";
import { expect, test, vi } from "vitest";
import { runBatch } from "./batch.ts";
import { elevenLabs } from "./elevenlabs.ts";
import type { SpeechProvider } from "./provider.ts";
import { audioName, readRecordings, sha256 } from "./recordings.ts";
import { ratingBatch, readRatingAnswer } from "./speakers.ts";
import { uploadRecordings } from "./upload.ts";

const voices = [
  { id: "female", name: "A", model: "fake/model", modelName: "Fake", settings: {}, speaker: "female" },
  { id: "male", name: "B", model: "fake/model", modelName: "Fake", settings: {}, speaker: "male" },
] as const;
// A 440 Hz tone switches from the left channel at 25% to the right at 50%.
const audio = await readFile(new URL("../samples/stereo-tone.mp3", import.meta.url));
const peaks = [
  24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24,
  51, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 47, 48, 48,
];
const sentence = (ref: string, text: string): RecordingSentence => ({ source: "example", ref, language: "ja", text });

test("estimates without writes and resumes inside the account reserve and total limit", async () => {
  const root = await mkdtemp(join(tmpdir(), "speech-batch-"));
  const directory = join(root, "run");
  const synthesize = vi.fn<SpeechProvider["synthesize"]>().mockResolvedValue({ audio, cost: 3 });
  const balance = vi.fn().mockResolvedValue({ plan: "Test", used: 1, limit: 5_009, reserve: 5_000 });
  const provider: SpeechProvider = {
    name: "Fake", unit: "credits", outputFormat: "mp3", voices, quote: () => ({ expected: 3, maximum: 5 }),
    balance, synthesize,
  };
  const candidates = [sentence("1", "一番"), sentence("2", "一番"), sentence("3", "二番"), sentence("4", "三番")];
  const batch = ratingBatch(candidates, new Map(), 1)!;
  const answer = { version: 1, task: batch.task, batchId: batch.batchId, model: "fake/speaker-1", route: "local",
    ratings: [{ key: batch.sentences[0], male: 0.1 }] };
  const ratings = readRatingAnswer(batch, answer);
  expect(() => readRatingAnswer(batch, { ...answer, ratings: [] })).toThrow(/missing 1/);
  const inputs = { directory, dataset: "fixture", baseline: [], baselineHash: "", candidates, ratings, provider, limit: 7 };
  try {
    const estimate = await runBatch({ ...inputs, estimate: true });
    expect(estimate).toMatchObject({ remaining: 5_008, available: 7, characters: 2, cost: 3, selected: candidates.slice(0, 2) });
    expect(synthesize).not.toHaveBeenCalled();
    expect(existsSync(directory)).toBe(false);

    expect(await runBatch({ ...inputs, estimate: false })).toMatchObject({ recorded: 2, cost: 3, exhausted: true });
    expect(synthesize).toHaveBeenCalledOnce();
    expect(synthesize.mock.calls[0]?.[0].voice.id).toBe("female");
    expect(await runBatch({ ...inputs, estimate: false, stopped: () => true })).toMatchObject({ recorded: 2, cost: 0 });
    expect(await runBatch({ ...inputs, estimate: true })).toMatchObject({ selected: [], available: 4 });
    await runBatch({ ...inputs, estimate: false });
    expect(synthesize).toHaveBeenCalledOnce();

    balance.mockResolvedValue({ plan: "Test", used: 4, limit: 5_009, reserve: 5_000 });
    expect(await runBatch({ ...inputs, limit: 50, estimate: false })).toMatchObject({ available: 5, recorded: 3, cost: 3 });
    expect(synthesize).toHaveBeenCalledTimes(2);
    const sections = readRecordings(await readFile(join(directory, "recordings.jsonl.gz")));
    const rows = sections[0]!.recordings;
    expect(rows.map(({ ref }) => ref)).toEqual(["1", "2", "3"]);
    expect(rows[0]?.key).toBe(rows[1]?.key);
    expect(rows[0]?.sha256).toBe(sha256(audio));
    for (const row of rows) expect(row.peaks).toEqual(peaks);

    const existing = new Set([audioName(rows[0]!.key)]);
    const bucket = {
      has: async (name: string) => existing.has(name),
      putIfMissing: async (name: string) => { existing.add(name); return true; },
    };
    const render = vi.fn(async (_file: string, _rate: number, directory: string) => {
      const file = join(directory, "fake.mp3");
      await writeFile(file, audio);
      return file;
    });
    const audioDirectory = join(directory, "audio");
    expect(await uploadRecordings(sections, audioDirectory, bucket, render)).toEqual({ originals: 2, uploaded: 5, skipped: 1 });
    expect(await uploadRecordings(sections, audioDirectory, bucket, render)).toEqual({ originals: 2, uploaded: 0, skipped: 6 });
    expect(render.mock.calls.map(([, rate]) => rate)).toEqual([0.5, 0.75, 0.5, 0.75]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("recovers waveform peaks from saved audio when the manifest was not written", async () => {
  const directory = await mkdtemp(join(tmpdir(), "speech-recover-"));
  const synthesize = vi.fn<SpeechProvider["synthesize"]>().mockResolvedValue({ audio, cost: 1 });
  const provider: SpeechProvider = {
    name: "Fake", unit: "credits", outputFormat: "mp3", voices, quote: () => ({ expected: 1, maximum: 2 }), synthesize,
  };
  const inputs = { directory, dataset: "fixture", baseline: [], baselineHash: "", ratings: new Map(), provider,
    candidates: [sentence("1", "First")], limit: 2, estimate: false };
  const manifest = join(directory, "recordings.jsonl.gz");
  try {
    await runBatch(inputs);
    await rm(manifest);
    expect(await runBatch(inputs)).toMatchObject({ recorded: 1, characters: 0, cost: 0 });
    const sections = readRecordings(await readFile(manifest));
    expect(sections[0]?.recordings[0]?.peaks).toEqual(peaks);
    expect(synthesize).toHaveBeenCalledOnce();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("reserves an interrupted request and resumes without sending it again", async () => {
  const directory = await mkdtemp(join(tmpdir(), "speech-interrupt-"));
  const synthesize = vi.fn<SpeechProvider["synthesize"]>()
    .mockResolvedValue({ audio, cost: 1 }).mockRejectedValueOnce(new Error("connection dropped"));
  const provider: SpeechProvider = {
    name: "Fake", unit: "credits", outputFormat: "mp3", voices, quote: () => ({ expected: 1, maximum: 2 }), synthesize,
  };
  const inputs = { directory, dataset: "fixture", baseline: [], baselineHash: "", ratings: new Map(), provider,
    candidates: [sentence("1", "First"), sentence("2", "Second")], limit: 5, estimate: false };
  try {
    await expect(runBatch(inputs)).rejects.toThrow("connection dropped");
    const resumed = await runBatch(inputs);
    expect(resumed).toMatchObject({ available: 3, recorded: 1, cost: 1 });
    expect(resumed.uncertain).toHaveLength(1);
    expect(synthesize.mock.calls.map(([request]) => request.text)).toEqual(["First", "Second"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test.each([
  { charge: 1, error: /no complete MP3 frames/ },
  { charge: 4, error: /charged 4 credits, above its maximum of 3/ },
])("retains an undecodable response charged at $charge credits", async ({ charge, error }) => {
  const directory = await mkdtemp(join(tmpdir(), "speech-bad-audio-"));
  const invalidAudio = Buffer.from("invalid audio");
  const synthesize = vi.fn<SpeechProvider["synthesize"]>()
    .mockResolvedValueOnce({ audio: invalidAudio, cost: charge })
    .mockResolvedValue({ audio, cost: 2 });
  const provider: SpeechProvider = {
    name: "Fake", unit: "credits", outputFormat: "mp3", voices, quote: () => ({ expected: 1, maximum: 3 }), synthesize,
  };
  const inputs = { directory, dataset: "fixture", baseline: [], baselineHash: "", ratings: new Map(), provider,
    candidates: [sentence("1", "First"), sentence("2", "Second")], limit: charge + 3, estimate: false };
  try {
    await expect(runBatch(inputs)).rejects.toThrow(error);
    const [filename] = await readdir(join(directory, "audio"));
    expect(await readFile(join(directory, "audio", filename!))).toEqual(invalidAudio);

    if (charge > 3) {
      await expect(runBatch(inputs)).rejects.toThrow(/Reconcile the charge before continuing/);
      expect(synthesize).toHaveBeenCalledOnce();
      return;
    }
    const result = await runBatch(inputs);
    expect(result).toMatchObject({ available: 3, recorded: 1, cost: 2, uncertain: [filename!.slice(0, -4)] });
    expect(synthesize.mock.calls.map(([request]) => request.text)).toEqual(["First", "Second"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("ElevenLabs estimate reads the subscription without synthesizing", async () => {
  const directory = await mkdtemp(join(tmpdir(), "speech-subscription-"));
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () =>
    Response.json({ tier: "creator", character_count: 45_000, character_limit: 51_000 }));
  vi.stubGlobal("fetch", fetch);
  try {
    const result = await runBatch({ directory, dataset: "fixture", baseline: [], baselineHash: "", ratings: new Map(),
      provider: elevenLabs("test"), candidates: [sentence("1", "あ！")], limit: 10_000, estimate: true });
    expect(result).toMatchObject({ remaining: 6_000, available: 1_000, characters: 2 });
    expect(fetch).toHaveBeenCalledExactlyOnceWith("https://api.elevenlabs.io/v1/user/subscription", expect.not.objectContaining({ method: "POST" }));
    expect(existsSync(join(directory, "run.json"))).toBe(false);
  } finally {
    vi.unstubAllGlobals();
    await rm(directory, { recursive: true, force: true });
  }
});
