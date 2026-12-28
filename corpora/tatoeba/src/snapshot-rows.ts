import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { lfLines } from "./lines.ts";
import { cc0, license } from "./pin.ts";

export interface SnapshotSentence {
  id: number;
  text: string;
  author?: string | null;
  license?: string | null;
}

export interface SnapshotRow extends SnapshotSentence {
  translations: SnapshotSentence[];
}

export function allowed(sentence: SnapshotSentence): boolean {
  return sentence.license === cc0 || sentence.license === license;
}

export async function* snapshotRows(snapshot: Buffer, expectedDate?: string): AsyncGenerator<SnapshotRow> {
  const stream = createGunzip();
  const source = Readable.from([snapshot]);
  source.pipe(stream);
  try {
    let lineNumber = 0;
    for await (const line of lfLines(stream)) {
      lineNumber++;
      if (lineNumber === 1) {
        const meta = JSON.parse(line) as { kind?: string; exported?: string };
        if (meta.kind !== "meta" || !meta.exported || (expectedDate && meta.exported !== expectedDate)) {
          throw new Error(expectedDate ? `Expected Tatoeba snapshot for ${expectedDate}` : "Expected Tatoeba snapshot metadata");
        }
      } else {
        yield JSON.parse(line) as SnapshotRow;
      }
    }
    if (lineNumber < 2) throw new Error("Tatoeba snapshot has no sentence records");
  } finally {
    source.destroy();
    stream.destroy();
  }
}
