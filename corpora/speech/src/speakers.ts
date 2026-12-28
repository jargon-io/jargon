import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { batchAnswerSchema, batchFile, readBatchAnswer } from "@jargon/annotate";
import type { RecordingSentence } from "@jargon/db";
import { sha256, type Voice } from "./recordings.ts";

const task = "speaker-rating";
const scale = [0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95];
const system = [
  "Rate each sentence for a language-learning recording in a woman's or a man's voice.",
  "Give the probability a native listener would expect a man to say the sentence. Rate the speaker, not the people mentioned.",
  "Use cues in pronouns, forms of address, sentence endings, register and context. Use 0.5 if the sentence gives no reliable cue.",
  "Reserve 0.2 or below and 0.8 or above for clear cues. Return one rating per input with its key.",
].join(" ");
const schema = batchAnswerSchema(task, "ratings", {
  type: "array",
  items: {
    type: "object", required: ["key", "male"], additionalProperties: false,
    properties: { key: { type: "string", pattern: "^[a-f0-9]{64}$" }, male: { enum: scale } },
  },
});

type Line = { kind?: string; key: string; male: number };
export type Ratings = ReadonlyMap<string, number>;

const ratingKey = (language: string, text: string) => sha256(JSON.stringify([language, text]));
const existingKey = (text: string) => sha256(text).slice(0, 16);

export function readJapaneseRatings(jsonl: string): Map<string, number> {
  const [header, ...rows] = jsonl.trimEnd().split("\n").map((line) => JSON.parse(line) as Line);
  if (header?.kind !== "meta") throw new Error("Speaker ratings must start with metadata");
  return new Map(rows.map(({ key, male }) => {
    if (!/^[a-f0-9]{16}$/.test(key) || !scale.includes(male)) throw new Error(`Invalid speaker rating ${key}`);
    return [key, male];
  }));
}

export function speakerRating(ratings: Ratings, language: string, text: string): number | undefined {
  return ratings.get(ratingKey(language, text)) ?? (language === "ja" ? ratings.get(existingKey(text)) : undefined);
}

export function voiceFor(language: string, text: string, voices: readonly Voice[], male?: number): Voice {
  const hash = ratingKey(language, text);
  const even = voices[Number.parseInt(hash.slice(0, 8), 16) % voices.length]!;
  const woman = voices.find((voice) => voice.speaker === "female");
  const man = voices.find((voice) => voice.speaker === "male");
  if (male === undefined || voices.length !== 2 || !woman || !man) return even;
  if (male >= 0.8) return man;
  if (male <= 0.2) return woman;
  const draw = Number.parseInt(hash.slice(8, 16), 16) / 2 ** 32;
  if (even === woman && draw < 2 * male - 1) return man;
  if (even === man && draw < 1 - 2 * male) return woman;
  return even;
}

type Item = Pick<RecordingSentence, "language" | "text"> & { key: string };

function makeRatingBatch(batchId: string, items: readonly Item[]) {
  const user = JSON.stringify(items);
  return batchFile(task, batchId, sha256(user), items.map(({ key }) => key), system, user, schema);
}

export function ratingBatch(sentences: readonly RecordingSentence[], ratings: Ratings, count: number) {
  const items = new Map<string, Item>();
  for (const { language, text } of sentences) {
    if (speakerRating(ratings, language, text) !== undefined) continue;
    const key = ratingKey(language, text);
    items.set(key, { key, language, text });
    if (items.size === count) break;
  }
  return items.size ? makeRatingBatch(randomUUID(), [...items.values()]) : undefined;
}

export function readRatingAnswer(batch: ReturnType<typeof makeRatingBatch>, answer: unknown): Map<string, number> {
  const items = JSON.parse(batch.user) as Item[];
  const keys = new Set(items.map(({ language, text }) => ratingKey(language, text)));
  if (keys.size !== items.length || items.some(({ key, language, text }) => key !== ratingKey(language, text))
      || !isDeepStrictEqual(batch, makeRatingBatch(batch.batchId, items))) {
    throw new Error("Speaker batch does not match its input or prompt");
  }
  const { rows } = readBatchAnswer(task, batch.batchId, "ratings", answer);
  const ratings = new Map<string, number>();
  for (const value of rows) {
    const row = value as Line;
    if (!row || typeof row !== "object" || Object.keys(row).length !== 2
        || !keys.delete(row.key) || !scale.includes(row.male)) {
      throw new Error("Invalid, duplicate or unrequested speaker rating");
    }
    ratings.set(row.key, row.male);
  }
  if (keys.size) throw new Error(`Answer is missing ${keys.size} speaker ratings`);
  return ratings;
}
