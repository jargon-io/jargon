import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { constants, createZstdCompress, createZstdDecompress } from "node:zlib";
import type { Db } from "./dataset.ts";

const batch = 1 << 20;

async function* batched(rows: AsyncIterable<unknown>): AsyncGenerator<Buffer> {
  let held: Buffer[] = [];
  let size = 0;
  for await (const chunk of rows) {
    held.push(chunk as Buffer);
    size += (chunk as Buffer).length;
    if (size >= batch) {
      const all = Buffer.concat(held, size);
      let pos = 0;
      for (; pos + batch <= all.length; pos += batch) yield all.subarray(pos, pos + batch);
      held = [all.subarray(pos)];
      size = all.length - pos;
    }
  }
  if (size > 0) yield Buffer.concat(held, size);
}

/** Writes the rows of `select` to `path` as binary `COPY` compressed with zstd. */
export async function writeCopy(db: Db, select: string, path: string): Promise<void> {
  const rows = await db.unsafe(`COPY (${select}) TO STDOUT (FORMAT binary)`).readable();
  const zstd = createZstdCompress({
    params: { [constants.ZSTD_c_compressionLevel]: 3, [constants.ZSTD_c_checksumFlag]: 1 },
  });
  await pipeline(rows, batched, zstd, createWriteStream(path));
}

/** Sends `COPY` binary under zstd, as `writeCopy` writes it, to `columns` of `table`. */
export async function readCopy(db: Db, table: string, columns: readonly string[], path: string, digest?: string): Promise<void> {
  const writable = await db.unsafe(`COPY ${table} (${columns.join(", ")}) FROM STDIN (FORMAT binary)`).writable();
  const source = createReadStream(path);
  const decompress = createZstdDecompress();
  if (digest === undefined) {
    await pipeline(source, decompress, writable);
    return;
  }
  async function* verify(chunks: AsyncIterable<Buffer>) {
    const hash = createHash("sha256");
    for await (const chunk of chunks) {
      hash.update(chunk);
      yield chunk;
    }
    if (hash.digest("hex") !== digest) throw new Error(`Pack COPY digest differs from the manifest for ${table}`);
  }
  await pipeline(source, verify, decompress, writable);
}
