import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { buildPack, insertSource } from "@jargon/build";
import { connect, Dictionary, loadDataset } from "@jargon/db";
import { expect, test, vi } from "vitest";
import { buildSpeechPack, writeSpeechPack } from "./pack.ts";
import { pin } from "./pin.ts";

const adminUrl = process.env.JARGON_TEST_DATABASE_URL;

test("rejects input that differs from the recording pin before opening a database", async () => {
  const directory = await mkdtemp(join(tmpdir(), "jargon-speech-pin-"));
  try {
    await writeFile(join(directory, pin.filename), gzipSync("{}\n"));
    await expect(buildSpeechPack("", "", "", { directory })).rejects.toThrow(/SHA-256 .* expected/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test.skipIf(!adminUrl)("loads speech from a matching pack for the sentence page and search results", async () => {
  const directory = await mkdtemp(join(tmpdir(), "jargon-speech-test-"));
  const tatoeba = join(directory, "tatoeba");
  const speech = join(directory, "speech");
  const cc0 = "CC0-1.0";
  const shareAlike = "CC-BY-SA-4.0";
  const admin = connect(adminUrl!);
  const databaseName = `speech_${randomUUID().replaceAll("-", "")}`;
  const database = new URL(adminUrl!);
  database.pathname = `/${databaseName}`;
  const url = database.href;
  let dictionary: Dictionary | undefined;
  try {
    await admin`CREATE DATABASE ${admin(databaseName)}`;
    const excerpt = await readFile(new URL("../samples/recordings.jsonl", import.meta.url), "utf8");
    const [meta, firstLine, secondLine] = excerpt.trimEnd().split("\n");
    const first = JSON.parse(firstLine!) as {
      source: string; ref: string; text: string; key: string; durationMs: number; peaks: number[];
    };
    const second = JSON.parse(secondLine!) as typeof first;
    const custom = { ...second, ref: "21", key: "e".repeat(32), voice: "custom" };
    const dependency = await buildPack(url, tatoeba, { id: "tatoeba", version: "test", license: shareAlike, dependencies: [] }, async (db) => {
      await insertSource(db, ["tatoeba", "Tatoeba", "Fixture", "test", "https://tatoeba.org", "", "", shareAlike, "", ""], { language: null, corpus: null });
      await db`INSERT INTO sentence (id, source_id, source_ref, language, text, license) VALUES
        (12, 'tatoeba', ${first.ref}, 'ja', ${first.text}, ${shareAlike}),
        (17, 'tatoeba', ${second.ref}, 'ja', ${second.text}, ${cc0}),
        (18, 'tatoeba', '18', 'en', 'Fixture translation', ${cc0}),
        (19, 'tatoeba', '19', 'ja', ${first.text}, ${shareAlike}),
        (20, 'tatoeba', '20', 'ja', 'あ！', ${cc0}),
        (21, 'tatoeba', '21', 'ja', ${custom.text}, ${cc0})`;
      await db`INSERT INTO translation (source_id, sentence_id, translation_id) VALUES ('tatoeba', 12, 18)`;
    });
    const input = gzipSync([
      meta, firstLine, secondLine,
      JSON.stringify({ ...first, source: "other" }),
      JSON.stringify({ ...first, ref: "0" }),
      JSON.stringify({ ...first, text: first.text + "?" }),
      JSON.stringify({ ...first, ref: "19" }),
      JSON.stringify({ kind: "meta", provider: "Fixture", outputFormat: "mp3", speakerVersion: "3", ranAt: "2026-12-10T00:00:00Z",
        voices: [{ id: "custom", name: "Test", model: "fixture/test", modelName: "Test", settings: {} }] }),
      JSON.stringify(custom),
    ].join("\n"));
    const { manifest, counts } = await writeSpeechPack(url, speech, tatoeba, input);
    expect(counts).toEqual({ linked: 4, outsideCorpus: 1, missing: 1, mismatch: 1 });
    expect(manifest.dependencies).toEqual([{ id: "tatoeba", contentHash: dependency.contentHash }]);
    expect(manifest.rowCounts).toEqual({ source: 3, producer: 3, derivation: 4, media: 3, sentence_media: 4 });
    expect(manifest.license).toBe(`${shareAlike} AND ${cc0}`);
    expect(manifest.sources.filter(({ id }) => id.startsWith("speech-elevenlabs-")).map(({ id, producer }) =>
      [id, producer?.model, producer?.parameters?.voice_settings])).toEqual(
      ["kazuha", "ryu"].map((name) => [`speech-elevenlabs-${name}`, "eleven_v4",
        { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: 1 }]),
    );
    await expect(loadDataset(url, [speech])).rejects.toThrow(/tatoeba/);
    const { id } = await loadDataset(url, [speech, tatoeba]);
    dictionary = await Dictionary.open(url, { dataset: id });
    const expected = {
      url: `https://media.jargon.io/${first.key}.mp3`, mime: "audio/mpeg", durationMs: first.durationMs,
      peaks: first.peaks, voice: "Ryu", license: shareAlike, licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    };
    expect((await dictionary.sentence("tatoeba", first.ref))?.speech).toMatchObject([expected]);
    expect((await dictionary.sentence("tatoeba", custom.ref))?.speech).toMatchObject([{
      url: `https://media.jargon.io/${custom.key}.mp3`, voice: "Test", machine: "Fixture Test",
    }]);
    expect(await dictionary.recordingSentences("tatoeba", "ja")).toMatchObject([{ ref: "20" }]);
    const list = await dictionary.search(first.text, 1, 16, undefined, { kind: "sentence" });
    expect(list.results).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "sentence", sentence: expect.objectContaining({ speech: [expect.objectContaining(expected)] }) }),
    ]));

    vi.stubEnv("JARGON_MEDIA_BASE_URL", "https://example.org/audio/");
    expect((await dictionary.sentence("tatoeba", second.ref))?.speech).toMatchObject([{
      url: `https://example.org/audio/${second.key}.mp3`, voice: "Kazuha", license: cc0,
      slowUrls: { 0.5: `https://example.org/audio/${second.key}.mp3.rubberband-r3-v1-0.5x.mp3`,
        0.75: `https://example.org/audio/${second.key}.mp3.rubberband-r3-v1-0.75x.mp3` },
    }]);
  } finally {
    vi.unstubAllEnvs();
    await dictionary?.close();
    try {
      await admin`DROP DATABASE IF EXISTS ${admin(databaseName)} WITH (FORCE)`;
    } finally {
      await admin.end();
    }
    await rm(directory, { recursive: true, force: true });
  }
}, 30_000);
