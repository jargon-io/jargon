import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gunzipSync } from "node:zlib";
import { expect, test } from "vitest";

const exec = promisify(execFile);
const cli = fileURLToPath(new URL("./snapshot.ts", import.meta.url));
const date = "2026-12-26";
const filename = `tatoeba-jpn-eng-${date}.jsonl.gz`;
const fixture = (path: string) => new URL(`../samples/exports/${path}`, import.meta.url);
const japanese = "jpn/jpn_sentences_detailed.tsv";
const paths = [
  japanese, "eng/eng_sentences_detailed.tsv", "jpn/jpn-eng_links.tsv",
  "jpn/jpn_sentences_CC0.tsv", "eng/eng_sentences_CC0.tsv",
];

async function withExports(testExports: (base: string) => Promise<void>, englishDate = date) {
  const data = new Map<string, Buffer>();
  for (const path of paths) {
    const { stdout } = await exec("bzip2", ["-c", fileURLToPath(fixture(path))], { encoding: "buffer" });
    data.set(`/exports/${path}.bz2`, stdout);
  }
  const server = createServer((request, response) => {
    const path = request.url ?? "";
    const bytes = data.get(path);
    if (!bytes) {
      response.writeHead(404).end();
      return;
    }
    const modified = path.startsWith("/exports/eng/") ? englishDate : date;
    response.writeHead(200, { "Last-Modified": new Date(modified).toUTCString() }).end(bytes);
  });
  try {
    await once(server.listen(0, "127.0.0.1"), "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected an HTTP server port");
    await testExports(`http://127.0.0.1:${address.port}/exports`);
  } finally {
    server.close();
  }
}

function snapshot(base: string, directory: string) {
  return exec(process.execPath, [cli, directory], { env: { ...process.env, TATOEBA_EXPORTS: base } });
}

test("writes the same snapshot twice from the Tatoeba export excerpt", { timeout: 15_000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "jargon-snapshot-test-"));
  try {
    await withExports(async (base) => {
      const first = join(directory, "first");
      const second = join(directory, "second");
      const { stdout } = await snapshot(base, first);
      await snapshot(base, second);
      const bytes = await readFile(join(first, filename));
      expect(bytes.equals(await readFile(join(second, filename)))).toBe(true);
      expect(stdout.trim()).toBe(`${createHash("sha256").update(bytes).digest("hex")}  ${join(first, filename)}`);

      const [metadata, ...rows] = gunzipSync(bytes).toString("utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
      expect(metadata).toMatchObject({
        kind: "meta", exported: date,
        source: { name: "Tatoeba", licenses: ["CC-BY-2.0-FR", "CC0-1.0"] },
        files: paths.map((path) => ({
          url: `https://downloads.tatoeba.org/exports/per_language/${path}.bz2`,
          sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
        })),
      });
      const untranslatedText = (await readFile(fixture(japanese), "utf8")).split("\n")[2]!.split("\t")[2];
      expect(rows).toMatchObject([
        { id: 4703, author: "Swift", license: "CC-BY-2.0-FR", translations: [{ id: 1277 }, { id: 1009343 }] },
        { id: 10359138, license: "CC0-1.0", translations: [{ id: 10359127, author: "Raizin", license: "CC0-1.0" }] },
        { id: 13492206, text: untranslatedText, translations: [] },
      ]);
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("refuses an export from a different week without publishing a snapshot", { timeout: 15_000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "jargon-snapshot-test-"));
  try {
    await withExports(async (base) => {
      await expect(snapshot(base, directory)).rejects.toThrow(/export date 2026-12-19 does not match the 2026-12-26 export/);
      expect(await readdir(directory)).toEqual([]);
    }, "2026-12-19");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
