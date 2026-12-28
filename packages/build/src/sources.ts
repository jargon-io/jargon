import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

export interface SourcePin {
  readonly filename: string;
  readonly url?: string;
  readonly sha256: string;
}

function verify(bytes: Buffer, pin: SourcePin, location: string): Buffer {
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== pin.sha256) throw new Error(`${location}: SHA-256 ${digest}, expected ${pin.sha256}`);
  return bytes;
}

async function download(url: string, pin: SourcePin): Promise<Buffer> {
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`GET ${url}: ${response.status}`);
  }
  return verify(Buffer.from(await response.arrayBuffer()), pin, url);
}

/** Uses a configured directory, otherwise tries the publisher URL if present and falls back to the mirror. */
export async function fetchPinned(pin: SourcePin, options: { directory?: string; mirror?: string } = {}): Promise<Buffer> {
  if (options.directory) {
    const file = join(options.directory, pin.filename);
    return verify(await readFile(file), pin, file);
  }
  const mirror = options.mirror;
  if (!pin.url) {
    if (!mirror) throw new Error(`${pin.filename}: set JARGON_SOURCE_DIR or JARGON_SOURCE_MIRROR`);
    return download(mirrorUrl(mirror, pin), pin);
  }
  try {
    return await download(pin.url, pin);
  } catch (upstream) {
    if (!mirror) throw upstream;
    try {
      return await download(mirrorUrl(mirror, pin), pin);
    } catch (fallback) {
      throw new AggregateError([upstream, fallback], `Cannot fetch pinned ${pin.filename} (${upstream}). Mirror failed (${fallback}).`);
    }
  }
}

function mirrorUrl(base: string, pin: SourcePin): string {
  return new URL(`sha256/${pin.sha256}`, `${base.replace(/\/+$/, "")}/`).href;
}

/** Reads the named regular JSON member of a verified gzip-compressed tar archive. */
export function readArchiveJson(archive: Buffer, member: string): unknown {
  const tar = gunzipSync(archive);
  for (let offset = 0; offset + 512 <= tar.length;) {
    const header = tar.subarray(offset, offset + 512);
    if (header[0] === 0) break;
    const name = header.toString("utf8", 0, 100).split("\0", 1)[0];
    const sizeField = header.toString("ascii", 124, 136).replace(/\0.*$/, "").trim();
    if (!/^[0-7]+$/.test(sizeField)) throw new Error(`Invalid archive member size for ${name}`);
    const size = Number.parseInt(sizeField, 8);
    const start = offset + 512;
    if (start + size > tar.length) throw new Error(`Truncated archive member ${name}`);
    if (name === member && (header[156] === 0 || header[156] === 48)) {
      return JSON.parse(tar.toString("utf8", start, start + size));
    }
    offset = start + Math.ceil(size / 512) * 512;
  }
  throw new Error(`Archive has no regular member ${member}`);
}
