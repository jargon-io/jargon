import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { checkPin, pin, sources, tagsPin } from "./pin.ts";

test("each source is an asset of the release it names", () => {
  for (const { tag, filename, url } of sources) {
    expect(url).toBe(`https://github.com/jargon-io/jargon/releases/download/${tag}/${filename}`);
  }
  expect(new Set(sources.map((s) => s.filename)).size).toBe(sources.length);
  // The build reads them in this order: the snapshot, the tag list, the check.
  expect(sources.map(({ filename, url, sha256 }) => ({ filename, url, sha256 }))).toEqual([pin, tagsPin, checkPin]);
  for (const { tag, filename, sha256 } of sources) {
    expect(sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(`${tag} ${filename}`).toMatch(/^[\w.-]+ [\w.-]+$/);
  }
});

test("Release packs downloads the build's sources from the same list", () => {
  const workflow = readFileSync(new URL("../../../.github/workflows/pack-release.yml", import.meta.url), "utf8");
  expect(workflow).toContain('import { sources } from "./corpora/tatoeba/src/pin.ts";');
  expect(workflow).toContain('JARGON_SOURCE_DIR="$RUNNER_TEMP/tatoeba-source" pnpm pack:tatoeba');
});
