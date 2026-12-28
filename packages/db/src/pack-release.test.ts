import { execFileSync } from "node:child_process";
import { link, mkdir, mkdtempDisposable, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { downloadPacks, packAssetName, unpackPack } from "./pack-release.ts";
import { packContentHash, type PackManifest } from "./pack.ts";
import { schemaVersion } from "./versions.ts";

const tag = `packs-${"a".repeat(64)}`;
const releasesUrl = "https://api.github.com/repos/jargon-io/jargon/releases";
// Keeps tar on macOS from adding a "._" file beside each entry.
const tarOptions = { env: { ...process.env, COPYFILE_DISABLE: "1" } };

async function fixture(directory: string, version = schemaVersion) {
  const contents: Omit<PackManifest, "contentHash"> = {
    id: "ja", version: "1", license: "CC0-1.0", dependencies: [], schemaVersion: version,
    sources: [], rowCounts: { source: 1 }, size: 1, files: { "source.copy.zst": "0".repeat(64) },
  };
  const manifest = { ...contents, contentHash: packContentHash(contents) };
  const archive = join(directory, "pack.tar");
  await writeFile(join(directory, "manifest.json"), JSON.stringify(manifest));
  await writeFile(join(directory, "source.copy.zst"), "x");
  execFileSync("tar", ["-cf", archive, "-C", directory, "manifest.json", "source.copy.zst"], tarOptions);
  return { manifest, archive };
}

it("downloads only the selected assets from a published pack release", async () => {
  await using work = await mkdtempDisposable(join(tmpdir(), "pack-release-test-"));
  const { manifest, archive } = await fixture(work.path);
  const assets = [
    { id: 1, name: packAssetName("ja", manifest.contentHash) },
    { id: 2, name: packAssetName("tatoeba", "b".repeat(64)) },
  ];
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json([
      { tag_name: "tatoeba-snapshot", assets: [] },
      { tag_name: tag, draft: false, prerelease: false, assets },
    ]))
    .mockResolvedValueOnce(new Response(Uint8Array.from(await readFile(archive))));

  const [pack] = await downloadPacks(work.path, ["ja"], { fetch: request });
  expect(pack).toBe(join(work.path, "ja"));
  expect(await readFile(join(pack!, "manifest.json"), "utf8")).toBe(JSON.stringify(manifest));
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    `${releasesUrl}?per_page=100&page=1`, `${releasesUrl}/assets/1`,
  ]);
  expect(new Headers(request.mock.calls[1]![1]?.headers).get("accept")).toBe("application/octet-stream");
});

it("unpacks only regular top-level pack files", async () => {
  await using work = await mkdtempDisposable(join(tmpdir(), "pack-release-test-"));
  const { manifest, archive } = await fixture(work.path);
  const nested = join(work.path, "nested.copy.zst");
  await mkdir(nested);
  await writeFile(join(nested, "source.copy.zst"), "nested");
  await writeFile(join(work.path, "outside.copy.zst"), "outside");
  await writeFile(join(work.path, "extra.txt"), "extra");
  await symlink("extra.txt", join(work.path, "symlink.copy.zst"));
  await link(join(work.path, "source.copy.zst"), join(work.path, "hardlink.copy.zst"));
  execFileSync("tar", ["-cPf", archive, "-C", work.path, "manifest.json", "source.copy.zst",
    "nested.copy.zst", "extra.txt", "symlink.copy.zst", "hardlink.copy.zst",
    "-C", nested, "../outside.copy.zst"], tarOptions);

  const destination = join(work.path, "destination");
  await mkdir(destination);
  const directory = join(destination, "unpacked");
  await expect(unpackPack(archive, directory, packAssetName("ja", manifest.contentHash))).resolves.toEqual(manifest);
  expect(await readdir(destination)).toEqual(["unpacked"]);
  expect((await readdir(directory)).sort()).toEqual(["manifest.json", "source.copy.zst"]);
  expect(await readFile(join(directory, "source.copy.zst"), "utf8")).toBe("x");
});

it.each(["schema", "hash"])("refuses a downloaded pack with a mismatched %s", async (mismatch) => {
  await using work = await mkdtempDisposable(join(tmpdir(), "pack-release-test-"));
  const { manifest, archive } = await fixture(work.path, mismatch === "schema" ? "another-schema" : schemaVersion);
  const name = packAssetName("ja", mismatch === "hash" ? "b".repeat(64) : manifest.contentHash);
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ tag_name: tag, draft: false, prerelease: false, assets: [{ id: 1, name }] }))
    .mockResolvedValueOnce(new Response(Uint8Array.from(await readFile(archive))));

  await expect(downloadPacks(work.path, ["ja"], { tag, token: "test-token", fetch: request })).rejects.toThrow(
    mismatch === "schema" ? `Dataset schema another-schema differs from the required schema ${schemaVersion}` : name.slice(3, -4),
  );
  expect(request.mock.calls[0]![0]).toBe(`${releasesUrl}/tags/${tag}`);
  expect(new Headers(request.mock.calls[0]![1]?.headers).get("authorization")).toBe("Bearer test-token");
});
