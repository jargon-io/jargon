import { describe, expect, test } from "vitest";
import { hiraganaToKatakana, romajiToHiragana } from "./romaji.ts";

describe("romajiToHiragana", () => {
  test.each([
    ["taberu", "たべる"],
    ["nomu", "のむ"],
    ["shinbun", "しんぶん"],
    ["shimbun", "しんぶん"],
    ["sinbun", "しんぶん"],
    ["kitte", "きって"],
    ["matcha", "まっちゃ"],
    ["kyou", "きょう"],
    ["jisho", "じしょ"],
    ["chotto", "ちょっと"],
    ["tsukue", "つくえ"],
    ["fujisan", "ふじさん"],
    ["konnichiwa", "こんにちわ"],
    ["konnyaku", "こんにゃく"],
    ["hon", "ほん"],
    ["honn", "ほん"],
    ["kan'i", "かんい"],
    ["kani", "かに"],
    ["wo", "を"],
    ["fakkusu", "ふぁっくす"],
    ["ko-hi-", "こーひー"],
  ])("%s is %s", (romaji, kana) => {
    expect(romajiToHiragana(romaji)).toBe(kana);
  });

  test.each(["", "eat", "tsx", "xyz", "食べる", "たべる", "tab eru", "123", "nn"])("%j spells no kana", (text) => {
    expect(romajiToHiragana(text)).toBeUndefined();
  });
});

test("hiraganaToKatakana", () => {
  expect(hiraganaToKatakana("どりんく")).toBe("ドリンク");
  expect(hiraganaToKatakana("こーひー")).toBe("コーヒー");
});
