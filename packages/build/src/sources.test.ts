import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, expect, test, vi } from "vitest";
import { fetchPinned, readArchiveJson } from "./sources.ts";

const bytes = Buffer.from("pinned bytes");
const pin = {
  filename: "input.tgz",
  url: "https://publisher.example/input.tgz",
  sha256: createHash("sha256").update(bytes).digest("hex"),
};

afterEach(() => vi.unstubAllGlobals());

test("reads a local pin and refuses a different digest", async () => {
  const directory = await mkdtemp(join(tmpdir(), "jargon-source-"));
  try {
    await writeFile(join(directory, pin.filename), bytes);
    await expect(fetchPinned(pin, { directory })).resolves.toEqual(bytes);
    await writeFile(join(directory, pin.filename), "changed bytes");
    await expect(fetchPinned(pin, { directory })).rejects.toThrow(/SHA-256 .* expected/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("verifies mirror bytes after the publisher replaces its archive", async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response("changed bytes"))
    .mockResolvedValueOnce(new Response("pinned bytes"));
  vi.stubGlobal("fetch", fetch);
  await expect(fetchPinned(pin, { mirror: "https://mirror.example/raw" })).resolves.toEqual(bytes);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([pin.url, `https://mirror.example/raw/sha256/${pin.sha256}`]);

  fetch.mockResolvedValueOnce(new Response(null, { status: 404 })).mockResolvedValueOnce(new Response("changed bytes"));
  await expect(fetchPinned(pin, { mirror: "https://mirror.example/raw" })).rejects.toThrow(/Mirror failed.*SHA-256/);
});

test("reads only the named regular archive member", () => {
  const tar = Buffer.alloc(2048);
  const name = "dictionary.json";
  const json = '{"words":[]}';
  tar.write(name, 0);
  tar.write(json.length.toString(8).padStart(11, "0"), 124);
  tar.write("0", 156);
  tar.write(json, 512);
  const archive = gzipSync(tar);
  expect(readArchiveJson(archive, name)).toEqual({ words: [] });
  expect(() => readArchiveJson(archive, "missing.json")).toThrow("Archive has no regular member");
});
