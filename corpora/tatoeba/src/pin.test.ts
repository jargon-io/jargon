import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { sources } from "./pin.ts";

test("each source is an asset of the release it names", () => {
  for (const { tag, filename, url } of sources) {
    expect(url).toBe(`https://github.com/jargon-io/jargon/releases/download/${tag}/${filename}`);
  }
  expect(new Set(sources.map((s) => s.filename)).size).toBe(sources.length);
});

test("Release packs downloads the build's sources from the same list", () => {
  const workflow = readFileSync(new URL("../../../.github/workflows/pack-release.yml", import.meta.url), "utf8");
  expect(workflow).toContain('import { sources } from "./corpora/tatoeba/src/pin.ts";');
  expect(workflow).toContain('JARGON_SOURCE_DIR="$RUNNER_TEMP/tatoeba-source" pnpm pack:tatoeba');
});
