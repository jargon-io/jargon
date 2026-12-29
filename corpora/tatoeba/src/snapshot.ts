import { lfLines } from "@jargon/build";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import { cc0, license } from "./pin.ts";

const publisher = "https://downloads.tatoeba.org/exports/per_language/";
const files = {
  japanese: "jpn/jpn_sentences_detailed.tsv.bz2",
  english: "eng/eng_sentences_detailed.tsv.bz2",
  links: "jpn/jpn-eng_links.tsv.bz2",
  japaneseCc0: "jpn/jpn_sentences_CC0.tsv.bz2",
  englishCc0: "eng/eng_sentences_CC0.tsv.bz2",
};

interface Sentence {
  id: number;
  text: string;
  author: string | null;
  license: typeof license | typeof cc0;
}

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

async function downloadExports(directory: string, base: string) {
  let exported: string | undefined;
  const inputs = [];
  for (const path of Object.values(files)) {
    const url = new URL(path, base);
    const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    try {
      if (!response.ok) throw new Error(`GET ${url}: ${response.status}`);
      const modified = new Date(response.headers.get("last-modified") ?? "");
      if (Number.isNaN(modified.valueOf())) throw new Error(`${url}: missing or invalid Last-Modified`);
      const day = modified.toISOString().slice(0, 10);
      exported ??= day;
      // An export can finish the day after its Japanese sentence file.
      const nextDay = new Date(Date.parse(exported) + 86_400_000).toISOString().slice(0, 10);
      if (day !== exported && day !== nextDay) {
        throw new Error(`${url}: export date ${day} does not match the ${exported} export`);
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      const name = basename(path);
      await writeFile(join(directory, name), bytes);
      inputs.push({ name, url: new URL(path, publisher).href, sha256: sha256(bytes) });
    } finally {
      if (!response.bodyUsed) await response.body?.cancel();
    }
  }
  return {
    kind: "meta",
    exported: exported!,
    source: {
      name: "Tatoeba",
      url: "https://tatoeba.org",
      attribution: "Sentences and translations from Tatoeba contributors.",
      licenses: [license, cc0],
    },
    files: inputs,
  };
}

async function readRows(directory: string, path: string, visit: (fields: string[]) => void) {
  const file = join(directory, basename(path));
  const child = spawn("bzip2", ["-dc", file], { stdio: ["ignore", "pipe", "inherit"] });
  const completed = once(child, "close").then(([code]) => {
    if (code !== 0) throw new Error(`Could not decompress ${path} with bzip2 (exit ${code})`);
  });
  await Promise.all([
    completed,
    pipeline(child.stdout, async (input) => {
      for await (const line of lfLines(input)) {
        const row = line.replace(/\r$/, "");
        if (row) visit(row.split("\t"));
      }
    }),
  ]);
}

function sentenceId(id: string | undefined, path: string): number {
  const number = Number(id);
  if (!Number.isSafeInteger(number) || number < 1) throw new Error(`${path}: invalid sentence ID ${id}`);
  return number;
}

async function collectSentences(directory: string, path: string, cc0Ids: Set<number>, keep?: Set<number>) {
  const sentences = new Map<number, Sentence>();
  // Detailed export columns are ID, language, text, username, added and modified.
  await readRows(directory, path, ([rawId, , text, username]) => {
    const id = sentenceId(rawId, path);
    if (!text || (keep && !keep.has(id))) return;
    const author = username && username !== "\\N" ? username : null;
    sentences.set(id, { id, text, author, license: cc0Ids.has(id) ? cc0 : license });
  });
  return sentences;
}

async function makeSnapshot(output: string, base: string) {
  await mkdir(output, { recursive: true });
  const directory = await mkdtemp(join(output, ".tatoeba-"));
  try {
    const meta = await downloadExports(directory, base);
    const cc0Ids = new Set<number>();
    for (const path of [files.japaneseCc0, files.englishCc0]) {
      await readRows(directory, path, ([id]) => cc0Ids.add(sentenceId(id, path)));
    }
    const links = new Map<number, Set<number>>();
    const englishIds = new Set<number>();
    await readRows(directory, files.links, ([ja, en]) => {
      const japanese = sentenceId(ja, files.links);
      const english = sentenceId(en, files.links);
      const translations = links.get(japanese) ?? new Set<number>();
      translations.add(english);
      links.set(japanese, translations);
      englishIds.add(english);
    });
    const japanese = await collectSentences(directory, files.japanese, cc0Ids);
    const english = await collectSentences(directory, files.english, cc0Ids, englishIds);
    if (!japanese.size) throw new Error("Tatoeba export has no Japanese sentences");

    function* rows() {
      yield JSON.stringify(meta) + "\n";
      for (const id of [...japanese.keys()].sort((a, b) => a - b)) {
        const translations = [...(links.get(id) ?? [])]
          .sort((a, b) => a - b)
          .flatMap((target) => english.get(target) ?? []);
        yield JSON.stringify({ ...japanese.get(id)!, translations }) + "\n";
      }
    }

    const name = `tatoeba-jpn-eng-${meta.exported}.jsonl.gz`;
    const temporary = join(directory, name);
    await pipeline(rows(), createGzip({ level: 9 }), createWriteStream(temporary));
    const digest = sha256(await readFile(temporary));
    const snapshot = join(output, name);
    await rename(temporary, snapshot);
    return { snapshot, digest };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

const [output, ...extra] = process.argv.slice(2);
if (!output || extra.length) throw new Error("usage: pnpm snapshot:tatoeba <output directory>");
const base = `${(process.env.TATOEBA_EXPORTS ?? publisher).replace(/\/+$/, "")}/`;
const { snapshot, digest } = await makeSnapshot(resolve(output), base);
console.log(`${digest}  ${snapshot}`);
