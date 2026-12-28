import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { link, rm } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";

export const model = {
  id: "google/gemini-embedding-2",
  name: "Gemini Embedding 2",
  dimensions: 768,
  queryPrefix: "task: search result | query: ",
  documentPrefix: "title: none | text: ",
} as const;

export const license = "CC-BY-SA-4.0";
const format = "jargon-sense-vectors";
const keyBytes = 16;
const recordBytes = keyBytes + model.dimensions;
const headerLimit = 4096;
const dateRange = /^\d{4}-\d{2}-\d{2}(?:\/\d{4}-\d{2}-\d{2})?$/;

export function textKey(text: string) {
  return createHash("sha256").update(text).digest("hex").slice(0, keyBytes * 2);
}

export async function readVectors(path: string, wanted?: ReadonlySet<string>) {
  const kept = new Map<string, Buffer>();
  const hash = createHash("sha256");
  let made = "";
  let count: number | undefined;
  let read = 0;
  let previous = "";
  await pipeline(createReadStream(path), async function* (chunks: AsyncIterable<Buffer>) {
    for await (const chunk of chunks) {
      hash.update(chunk);
      yield chunk;
    }
  }, createGunzip(), async (chunks: AsyncIterable<Buffer>) => {
    let pending: Buffer = Buffer.alloc(0);
    for await (const chunk of chunks) {
      const bytes = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      let offset = 0;
      if (count === undefined) {
        const newline = bytes.indexOf(10);
        if (newline > headerLimit || (newline < 0 && bytes.length > headerLimit)) throw new Error("Invalid vectors header");
        if (newline < 0) {
          pending = bytes;
          continue;
        }
        const header = JSON.parse(bytes.toString("utf8", 0, newline));
        if (header?.format !== format || header.version !== 1 || header.model !== model.id ||
            header.dimensions !== model.dimensions || header.documentPrefix !== model.documentPrefix ||
            !Number.isSafeInteger(header.count) || header.count < 0 ||
            typeof header.made !== "string" || !dateRange.test(header.made)) {
          throw new Error("Vectors must specify the supported format, model, dimensions, document prefix and date");
        }
        count = header.count;
        made = header.made;
        offset = newline + 1;
      }
      for (; offset + recordBytes <= bytes.length; offset += recordBytes) {
        const key = bytes.toString("hex", offset, offset + keyBytes);
        if (key <= previous || ++read > count!) throw new Error("Invalid count or key order in vectors file");
        previous = key;
        if (!wanted || wanted.has(key)) kept.set(key, bytes.subarray(offset + keyBytes, offset + recordBytes));
      }
      pending = bytes.subarray(offset);
    }
    if (pending.length || count === undefined || read !== count) throw new Error("Incomplete vectors file");
  });
  return { made, kept, sha256: hash.digest("hex") };
}

export function quantize(values: number[]) {
  // Match the stored vectors and the query embedder: take the leading dimensions before normalizing.
  const embedding = values.slice(0, model.dimensions);
  if (embedding.length !== model.dimensions || !embedding.every(Number.isFinite)) {
    throw new Error("Invalid embedding in model response");
  }
  const norm = Math.sqrt(embedding.reduce((sum, value) => sum + value ** 2, 0));
  if (!Number.isFinite(norm) || norm <= 0) {
    throw new Error("Invalid embedding in model response");
  }
  return Buffer.from(embedding.map((value) => Math.round(value / norm * 127)));
}

export function writeVectors(path: string, made: string, vectors: ReadonlyMap<string, Buffer>) {
  const header = {
    format, version: 1, model: model.id, dimensions: model.dimensions, documentPrefix: model.documentPrefix, count: vectors.size, made,
  };
  function* chunks() {
    yield Buffer.from(JSON.stringify(header) + "\n");
    for (const key of [...vectors.keys()].sort()) yield Buffer.concat([Buffer.from(key, "hex"), vectors.get(key)!]);
  }
  return writeNewFile(path, chunks());
}

async function writeNewFile(path: string, chunks: Iterable<Buffer>) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await pipeline(chunks, createGzip(), createWriteStream(temporary, { flags: "wx" }));
    await link(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
