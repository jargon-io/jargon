import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { loadDataset, schemaVersion } from "@jargon/db";
import { buildFixture } from "./fixture.ts";

const inputs = fileURLToPath(new URL("../../../fixtures/", import.meta.url));
const url = process.env.JARGON_TEST_DATABASE_URL;

test("rejects an incompatible pack manifest before connecting", async () => {
  const root = await mkdtemp(join(tmpdir(), "jargon-pack-version-"));
  try {
    await writeFile(join(root, "manifest.json"), JSON.stringify({ schemaVersion: "incompatible" }));
    await expect(loadDataset("invalid URL", root)).rejects.toThrow(/differs from the required schema/);
    await expect(loadDataset("invalid URL", root, { schemaVersion })).rejects.toThrow(/differs from the required schema/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test.skipIf(!url)("pinned samples produce a repeatable pack", async () => {
  const root = await mkdtemp(join(tmpdir(), "jargon-pack-test-"));
  try {
    const first = await buildFixture(url!, inputs, join(root, "a"));
    const second = await buildFixture(url!, inputs, join(root, "b"));
    expect(first.schemaVersion).toBe(schemaVersion);
    expect(first.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(second).toEqual(first);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);
