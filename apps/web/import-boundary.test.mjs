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
  'import "FILE:///workspace/packages/build/src/index.ts";',
  'export * from "@jargon/build";',
  'void import(`@jargon/build`);',
  'export type Builder = typeof import("@jargon/build");',
  'import builder = require("@jargon/build");',
  'require("@jargon/build");',
])("rejects %s in the web package", async (source) => {
  const [result] = await eslint.lintText(source, {
    filePath: "apps/web/src/example.ts",
  });

  expect(result.messages.filter((message) => message.ruleId === ruleId)).toEqual([
    expect.objectContaining({ severity: 2 }),
  ]);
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
  const localProtocol = /^(?:workspace:|file:|link:|npm:@jargon\/)/i;
  const localPath = /^(?:\.{1,2}|~)?[/\\]|^[a-z]:[/\\]/i;
  const localDependencies = dependencyGroups
    .flatMap((group) => Object.entries(manifest[group] ?? {}))
    .filter(([name, version]) =>
      name.startsWith("@jargon/") || localProtocol.test(version) || localPath.test(version),
    );

  expect(localDependencies).toEqual([["@jargon/db", "workspace:*"]]);
});

test.each([
  'import { useEffect } from "react"; useEffect(() => {});',
  'import React from "react"; React.useEffect(() => {});',
  'import { hydrateRoot } from "react-dom/client"; export { hydrateRoot };',
  'export const template = <input ref={null} />;',
  'export const template = <button onClick={() => {}}>Search</button>;',
])("rejects browser React in a static template: %s", async (source) => {
  const [result] = await eslint.lintText(source, { filePath: "apps/web/src/example.tsx" });
  expect(result.messages.map((message) => message.ruleId)).toEqual([
    expect.stringMatching(/^no-restricted-(imports|syntax)$/),
  ]);
});

test("allows static JSX and useId", async () => {
  const [result] = await eslint.lintText('import { useId } from "react"; export const template = () => <p id={useId()} />;', {
    filePath: "apps/web/src/example.tsx",
  });
  expect(result.messages).toEqual([]);
});
