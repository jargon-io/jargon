import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { createGunzip } from "node:zlib";
import { type Input, type Sample } from "./annotation.ts";

type Form = {
  dictionary: string;
  ref: string;
  spelling: string;
  tokens: { surface: string; reading?: string; pos?: string; inflectionForm?: string }[];
  parts: { state: string }[];
};

const { values } = parseArgs({ options: {
  input: { type: "string" }, out: { type: "string" }, entry: { type: "string", multiple: true },
} });

async function main() {
  if (!values.input || !values.out || !values.entry?.length) {
    throw new Error("Pass --input, --out and at least one --entry DICTIONARY/REF");
  }
  const input = JSON.parse(await readFile(values.input, "utf8")) as Input;
  const entries = new Set(values.entry);
  const known = new Set(input.lexicon.map(({ entry }) => entry));
  const matched = new Set<string>();
  const samples: Sample[] = [];
  const partFile = new URL("../word-parts/parts.jsonl.gz", import.meta.url);
  const lines = createInterface({ input: createReadStream(partFile).compose(createGunzip()), crlfDelay: Infinity });
  for await (const line of lines) {
    const { dictionary, ref, spelling, tokens, parts } = JSON.parse(line) as Form;
    const entry = `${dictionary}/${ref}`;
    if (!entries.has(entry) || !parts.some(({ state }) => state === "no-suitable-entry")) continue;
    if (!known.has(entry)) throw new Error(`Dictionary input is missing ${entry}`);
    matched.add(entry);
    samples.push({
      wordForm: entry, text: spelling, corpus: dictionary, sourceRef: ref, license: "CC-BY-SA-4.0",
      author: null, gold: false, translations: [],
      tokens: tokens.map(({ surface, reading, pos, inflectionForm }, position) => ({
        position, surface, reading: reading ?? null, pos: pos ?? null, inflection: inflectionForm ?? null,
      })),
    });
  }
  const missing = [...entries].filter((entry) => !matched.has(entry));
  if (missing.length) throw new Error(`No unresolved word parts for ${missing.join(", ")}`);
  if (new Set(samples.map(({ text }) => text)).size !== samples.length) {
    throw new Error("Pass entries with distinct unresolved spellings");
  }
  await writeFile(values.out, JSON.stringify({ ...input, counts: [], grammar: [], samples }) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ forms: samples.length }));
}

await main();
