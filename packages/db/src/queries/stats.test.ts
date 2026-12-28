import { describe, expect, it } from "vitest";
import { FrequencyStats } from "./stats.ts";

describe("FrequencyStats", () => {
  // 100 words tied at Zipf 3 and one rarer word, each spelled with a kanji of its own.
  const tied = Array.from({ length: 100 }, (_, i) => ({ text: String.fromCodePoint(0x4e00 + i), zipf: 3 }));
  const stats = new FrequencyStats([...tied, { text: "龍", zipf: 1 }]);

  it("ranks a word first in its tie, and counts only strictly rarer words as less common", () => {
    const word = stats.word(3);
    expect(word.rank).toBe(1);
    expect(word.moreCommonThan).toBeCloseTo(1 / 101, 4);
    expect(stats.word(1).moreCommonThan).toBe(0);
  });

  it("gives a word's rate per million words from its Zipf value", () => {
    expect(stats.word(3).perMillion).toBe(1);
    expect(stats.word(5).perMillion).toBe(100);
  });

  it("sums each counted spelling once, at its own value", () => {
    // The polite ending and 鱒 both count ます; 鱒's value also holds マス.
    const words = [{ text: "ます", zipf: 6 }, { text: "ます", zipf: 6.3 }];
    const shared = new FrequencyStats(words, [{ text: "ます", zipf: 6 }, { text: "マス", zipf: 6 }]);
    expect(shared.scripts).toEqual([
      { script: "Hiragana", share: 0.5 },
      { script: "Katakana", share: 0.5 },
      { script: "Kanji", share: 0 },
    ]);
    // Every word still ranks.
    expect(shared.word(6).total).toBe(2);
  });

  it("keeps a rare kanji's rate above zero", () => {
    const rare = new FrequencyStats([{ text: "人", zipf: 8 }, { text: "龍", zipf: 1 }]).kanji("龍")!;
    expect(rare.perMillion).toBeGreaterThan(0);
    expect(rare.moreCommonThan).toBe(0);
  });

  it("gives the words' curve as the share of their occurrences in each hundredth of them, the most common first", () => {
    const d = stats.word(3).distribution!.density;
    expect(d).toHaveLength(100);
    expect(d.reduce((sum, v) => sum + v, 0)).toBeCloseTo(1, 3);
    // 100 words at a thousand per billion and one at ten: each hundredth holds 1.01 words, and the last ends on the rare one.
    expect(d[0]).toBeCloseTo(1010 / 100010, 4);
    expect(d[99]).toBeCloseTo(20 / 100010, 5);
    expect(d).toEqual(d.toSorted((a, b) => b - a));
    // Every word gets the same curve, and its own rank places it.
    expect(stats.word(5).distribution).toBe(stats.word(3).distribution);
  });

  it("gives the kanji's curve as the share of written kanji in each hundredth of them, the most common first", () => {
    // 人 is written ten million times as often as 龍, and each is half the kanji.
    const pair = new FrequencyStats([{ text: "人", zipf: 8 }, { text: "龍", zipf: 1 }]);
    const d = pair.kanji("龍")!.distribution!.density;
    expect(d).toHaveLength(100);
    expect(d[0]).toBeCloseTo(0.02, 6);
    expect(d[49]! / d[50]!).toBeCloseTo(1e7, -3);
    expect([pair.kanji("人")!.rank, pair.kanji("龍")!.rank]).toEqual([1, 2]);
  });

  it("marks where each level starts among the words, so a word's rank falls inside its level's stretch", () => {
    // One word above Zipf 4.5, one on the cut at 4.5 (common), two on the cut at 3.75 (occasional), one at 2.5
    // (uncommon), three under 2.25 (rare).
    const words = [6, 4.5, 3.75, 3.75, 2.5, 2, 2, 2].map((zipf, i) => ({ text: String.fromCodePoint(0x4e00 + i), zipf }));
    const s = new FrequencyStats(words);
    expect(s.word(6).distribution!.levels).toEqual([0.125, 0.25, 0.5, 0.625]);
    for (const [zipf, level] of [[6, 1], [4.5, 2], [3.75, 3], [2.5, 4], [2, 5]] as const) {
      const { rank, total, distribution } = s.word(zipf);
      const starts = [0, ...distribution!.levels!, 1];
      expect(rank / total).toBeGreaterThan(starts[level - 1]!);
      expect(rank / total).toBeLessThanOrEqual(starts[level]!);
    }
  });

  it("marks where each level starts among the kanji, by the rating each rank gives", () => {
    // The first 159 ranks are core, the rest to 399 common, and 400 occasional (\`characterRating\`).
    const many = Array.from({ length: 400 }, (_, i) => ({ text: String.fromCodePoint(0x4e00 + i), zipf: 6 - i / 100 }));
    expect(new FrequencyStats(many).kanji("一")!.distribution!.levels).toEqual([0.3975, 0.9975, 1, 1]);
  });

  describe("a kanji no counted spelling holds", () => {
    // 玳瑁 counts as タイマイ, so no counted spelling holds 玳: its place comes from its word.
    const words = [
      { text: "人", zipf: 6 },
      { text: "亀", zipf: 3 },
      { text: "龍", zipf: 1.2 },
      { text: "タイマイ", zipf: 1.47 },
    ];
    const held = [
      { kanji: "玳", text: "玳瑁", zipf: 1.47 },
      { kanji: "人", text: "人", zipf: 6 },
      { kanji: "々", text: "人々", zipf: 5 },
    ];
    const stats = new FrequencyStats(words, words, held);

    it("ranks where its words' values fall among the counted kanji, and says what it came from", () => {
      const tai = stats.kanji("玳")!;
      // 10^1.47 per billion is under 亀's 10^3 and over 龍's 10^1.2.
      expect(tai).toMatchObject({ rank: 3, total: 3, derived: { from: "words", words: [{ text: "玳瑁", zipf: 1.47 }], total: 1 } });
      expect(tai.value).toBeLessThan(stats.kanji("亀")!.value!);
    });

    it("leaves the counted kanji's places as they were", () => {
      expect(["人", "亀", "龍"].map((k) => stats.kanji(k)!.rank)).toEqual([1, 2, 3]);
      expect(stats.kanji("人")).not.toHaveProperty("derived");
    });

    it("ranks a kanji no word is written with last, with no value", () => {
      const lone = stats.kanji("卺")!;
      expect(lone).toMatchObject({ rank: 3, derived: { from: "unwritten" } });
      expect(lone).not.toHaveProperty("value");
    });

    it("places nothing that isn't one kanji, nor 々, which repeats the kanji before it", () => {
      expect(stats.kanji("々")).toBeUndefined();
      expect(stats.kanji("タ")).toBeUndefined();
      expect(stats.kanji("玳瑁")).toBeUndefined();
    });
  });
});
