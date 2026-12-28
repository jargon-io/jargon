import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { isReviewCandidate } from "./screening.ts";
import { allowed, snapshotRows } from "./snapshot-rows.ts";

const [file, ...extra] = process.argv.slice(2);
if (!file || extra.length) throw new Error("usage: pnpm screen:tatoeba <snapshot.jsonl.gz>");

const snapshot = await readFile(file);
const candidates = new Set<number>();
for await (const sentence of snapshotRows(snapshot)) {
  if (!allowed(sentence)) continue;
  const translations = sentence.translations.filter(allowed);
  for (const value of [sentence, ...translations]) {
    if (candidates.has(value.id)) continue;
    if (!isReviewCandidate(value.text)) continue;
    candidates.add(value.id);
    const language = value === sentence ? "ja" : "en";
    process.stdout.write(JSON.stringify({ id: value.id, language, text: value.text }) + "\n");
  }
}
const sha256 = createHash("sha256").update(snapshot).digest("hex");
console.error(`${candidates.size} candidate sentences, snapshot SHA-256 ${sha256}`);
