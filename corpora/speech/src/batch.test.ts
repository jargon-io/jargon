import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
const audio = Buffer.alloc(208);
audio.set([0xff, 0xfb, 0x50, 0xc0]); // One complete 64 kbit/s Layer III frame.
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
