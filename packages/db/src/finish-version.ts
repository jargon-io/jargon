import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// The hash tracks changes to finishing independently of the base DDL.
const files = ["dataset", "difficulty", "finish", "frequency", "grammar-examples", "kanji-ranks", "search", "translations"];
let version: string | undefined;

export function finishVersion(): string {
  if (version === undefined) {
    const hash = createHash("sha256");
    for (const file of files) {
      hash.update(`${file}\0`).update(readFileSync(new URL(`./${file}.ts`, import.meta.url)));
    }
    version = hash.digest("hex").slice(0, 12);
  }
  return version;
}
