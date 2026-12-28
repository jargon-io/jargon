import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { extract } from "tar-stream";
import { packCopySuffix, packManifestFile, readPackManifest } from "./pack.ts";

const releasesUrl = "https://api.github.com/repos/jargon-io/jargon/releases";
const packTag = /^packs-[0-9a-f]{64}$/;
const packAsset = /^([A-Za-z0-9][A-Za-z0-9._-]*)-([0-9a-f]{64})\.tar$/;

interface Asset {
  id: number;
  name: string;
}

interface Release {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  assets: Asset[];
}

export function packAssetName(id: string, contentHash: string): string {
  const name = `${id}-${contentHash}.tar`;
  if (!packAsset.test(name)) throw new Error(`Invalid pack asset name ${name}`);
  return name;
}

export async function unpackPack(archive: string, directory: string, assetName: string) {
  const match = packAsset.exec(assetName);
  if (!match) throw new Error(`Invalid pack asset name ${assetName}`);
  const [, id, hash] = match;
  await mkdir(directory);
  const reader = extract();
  reader.on("entry", ({ name, type }, entry, next) => {
    const topLevel = !/[/\\:]/.test(name) && !name.includes("\0");
    if (type !== "file" || !topLevel || (name !== packManifestFile && !name.endsWith(packCopySuffix))) {
      entry.on("end", next);
      entry.resume();
      return;
    }
    void pipeline(entry, createWriteStream(join(directory, name), { flags: "wx" })).then(() => next(), next);
  });
  await pipeline(createReadStream(archive), reader);
  const manifest = await readPackManifest(directory);
  if (manifest.id !== id || manifest.contentHash !== hash) {
    throw new Error(`Pack ${manifest.id} has content hash ${manifest.contentHash}, expected ${id} with content hash ${hash}`);
  }
  return manifest;
}

export async function downloadPacks(
  directory: string, names: readonly string[], options: { tag?: string; token?: string; fetch?: typeof fetch } = {},
): Promise<string[]> {
  if (names.length === 0 || new Set(names).size !== names.length) {
    throw new Error("Select at least one pack and list each pack only once");
  }
  const request = options.fetch ?? fetch;
  async function get(url: string, accept = "application/vnd.github+json") {
    const headers = new Headers({ accept });
    if (options.token) headers.set("authorization", `Bearer ${options.token}`);
    const response = await request(url, { headers, signal: AbortSignal.timeout(300_000) });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`GET ${url}: ${response.status}`);
    }
    return response;
  }

  let release: Release | undefined;
  if (options.tag !== undefined) {
    if (!packTag.test(options.tag)) throw new Error(`Invalid pack release tag ${options.tag}`);
    release = await (await get(`${releasesUrl}/tags/${options.tag}`)).json() as Release;
  } else {
    for (let page = 1; release === undefined; page++) {
      const response = await get(`${releasesUrl}?per_page=100&page=${page}`);
      const releases = await response.json() as Release[];
      release = releases.find((candidate) => packTag.test(candidate.tag_name) && !candidate.draft && !candidate.prerelease);
      if (!response.headers.get("link")?.includes('rel="next"')) break;
    }
  }
  if (!release || release.draft || release.prerelease) throw new Error("No published pack release found");

  const selected = names.map((name) => {
    const assets = release.assets.filter((asset) => packAsset.exec(asset.name)?.[1] === name);
    if (assets.length !== 1) {
      throw new Error(`Expected one asset for pack ${name} in ${release.tag_name}, found ${assets.length}`);
    }
    return { name, asset: assets[0]! };
  });
  const directories: string[] = [];
  for (const { name, asset } of selected) {
    const archive = join(directory, asset.name);
    const response = await get(`${releasesUrl}/assets/${asset.id}`, "application/octet-stream");
    if (!response.body) throw new Error(`Empty response for pack ${name}`);
    await pipeline(response.body as ReadableStream, createWriteStream(archive, { flags: "wx" }));
    const path = join(directory, name);
    await unpackPack(archive, path, asset.name);
    await unlink(archive);
    directories.push(path);
  }
  return directories;
}
