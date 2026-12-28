import { describe, expect, test } from "vitest";
import { SentenceIndex } from "./sentence-index.ts";

const index = await SentenceIndex.from(
  [[
    { id: 1, text: "駅はどこですか。", rating: 1400 },
    { id: 2, text: "駅はどこですか？", rating: 1300 },
    { id: 3, text: "駅はどこですか。", rating: 1200 },
    { id: 4, text: "一番近い駅はどこですか？", rating: 1600 },
    { id: 5, text: "雨が降りそうだ。" },
    { id: 6, text: "猫語が少し分かります。", reading: "ねこごがすこしわかります。", rating: 1594 },
  ]],
  [[
    { sentenceId: 1, id: 11, text: "Where is the station?" },
    { sentenceId: 3, id: 12, text: "Where's the station?" },
    { sentenceId: 4, id: 13, text: "Where is the nearest station?" },
    { sentenceId: 5, id: 14, text: "It looks like rain." },
    { sentenceId: 5, id: 15, text: "It's going to rain, it seems." },
  ]],
);

describe("sentence index", () => {
  test("keeps the easiest of sentences with the same text", () => {
    expect(index.size).toBe(5);
    expect(index.idOf("駅はどこですか。")).toBe(3);
  });

  test("finds a sentence by its whole text with any closing punctuation first, then those that hold it, easiest first", () => {
    expect(index.find("駅はどこですか", 10)).toEqual([
      { id: 3, exact: true, rating: 1200 },
      { id: 2, exact: true, rating: 1300 },
      { id: 4, exact: false, rating: 1600 },
    ]);
    expect(index.find("駅はどこですか！", 10).map((m) => m.id)).toEqual([3, 2, 4]);
    expect(index.find("駅", 1).map((m) => m.id)).toEqual([3]);
    expect(index.find("雪", 10)).toEqual([]);
  });

  test("finds a sentence that writes the kana in kanji by its reading", () => {
    expect(index.findReading("ねこご", 10)).toEqual([{ id: 6, exact: false, rating: 1594 }]);
    expect(index.findReading("ねこごがすこしわかります", 10)).toEqual([{ id: 6, exact: true, rating: 1594 }]);
    expect(index.find("ねこご", 10)).toEqual([]);
  });

  test("finds a translation's whole words, the whole translation first, each sentence once", () => {
    expect(index.findTranslation("where is the station", 10)).toEqual([
      { id: 3, exact: true, translationId: 11, rating: 1200 },
    ]);
    expect(index.findTranslation("station", 10).map((m) => m.id)).toEqual([3, 4]);
    expect(index.findTranslation("rain", 10)).toEqual([{ id: 5, exact: false, translationId: 14 }]);
    // Words, not letters: "rain" isn't in "train".
    expect(index.findTranslation("ain", 10)).toEqual([]);
  });
});
