import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { packAssetName, unpackPack } from "../packages/db/src/pack-release.ts";
import { packManifestFile, readPackManifest } from "../packages/db/src/pack.ts";

const [output, ...directories] = process.argv.slice(2);
if (!output || !directories.length) {
  throw new Error("usage: node scripts/stage-pack-release.ts <new output directory> <pack directories...>");
}
const packs = await Promise.all(directories.map(async (directory) => ({
  directory, manifest: await readPackManifest(directory),
})));
packs.sort((a, b) => a.manifest.id.localeCompare(b.manifest.id));
if (new Set(packs.map(({ manifest }) => manifest.id)).size !== packs.length) {
  throw new Error("Release pack IDs must be unique");
}
const hash = createHash("sha256").update(packs.map(({ manifest }) => manifest.contentHash).join("\n")).digest("hex");
const tag = `packs-${hash}`;
const title = `Jargon packs ${hash.slice(0, 12)}`;
const notes = ["Each asset contains one pack and its manifest.", ""];
await mkdir(output);
await mkdir(join(output, "assets"));
await mkdir(join(output, "packs"));

for (const { directory, manifest } of packs) {
  const { id, version, contentHash, license, sources, dependencies, schemaVersion } = manifest;
  const name = packAssetName(id, contentHash);
  const archive = resolve(output, "assets", name);
  execFileSync("tar", [
    "--create", "--file", archive, "--directory", directory, "--format=ustar",
    "--mtime=@0", "--owner=0", "--group=0", "--mode=0644", "--",
    packManifestFile, ...Object.keys(manifest.files).sort(),
  ]);
  await unpackPack(archive, join(output, "packs", id), name);
  notes.push(
    `## \`${id}\``,
    "",
    `- Version \`${version}\``,
    `- Content hash \`${contentHash}\``,
    `- License \`${license}\``,
    `- Asset size ${(await stat(archive)).size} bytes`,
    `- Required schema \`${schemaVersion}\``,
    `- Dependencies ${dependencies.map(({ id, contentHash }) => `\`${id}\` at \`${contentHash}\``).join(", ") || "none"}`,
    "",
    ...sources.map(({ name, attribution, license, licenseUrl }) => `- ${name} ([${license}](${licenseUrl})). ${attribution}`),
    "",
  );
  console.log(`${id} ${contentHash} ${schemaVersion}`);
}

await writeFile(join(output, "tag"), tag + "\n");
await writeFile(join(output, "title"), title + "\n");
await writeFile(join(output, "notes.md"), notes.join("\n"));
