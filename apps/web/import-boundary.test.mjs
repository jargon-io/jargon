import { ESLint } from "eslint";
import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { expect, test } from "vitest";

const eslint = new ESLint({
  cwd: fileURLToPath(new URL("../..", import.meta.url)),
});
const ruleId = "workspace/web-imports";

test.each([
  'import "@jargon/build";',
  'import "@jargon/annotate";',
  'import "@jargon/ja";',
  'import "@jargon/db/src/index.ts";',
  'import "../../../packages/build/src/index.ts";',
  'import "../../../packages/annotate/src/index.ts";',
  'import "../../../languages/ja/src/index.ts";',
  'import "../../../corpora/example/index.ts";',
  'import "file:///workspace/packages/build/src/index.ts";',
  'export * from "@jargon/build";',
  'void import(`@jargon/build`);',
  'export type Builder = typeof import("@jargon/build");',
  'import builder = require("@jargon/build");',
  'require("@jargon/build");',
])("rejects %s in the web package", async (source) => {
  const [result] = await eslint.lintText(source, {
    filePath: "apps/web/src/example.ts",
  });

  expect(result.messages).toContainEqual(
    expect.objectContaining({ ruleId, severity: 2 }),
  );
});

test.each([
  'import "@jargon/db";',
  'import "node:path";',
  'import "./index.ts";',
  'import "../src/index.ts";',
])("allows %s in the web package", async (source) => {
  const [result] = await eslint.lintText(source, {
    filePath: "apps/web/src/example.ts",
  });

  expect(result.messages).toEqual([]);
});

test("declares @jargon/db as the only local web dependency", () => {
  const manifest = JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8"));
  const dependencyGroups = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
  const localDependencies = dependencyGroups
    .flatMap((group) => Object.entries(manifest[group] ?? {}))
    .filter(([, version]) => /^(workspace|file|link):/.test(version));

  expect(localDependencies).toEqual([["@jargon/db", "workspace:*"]]);
});
