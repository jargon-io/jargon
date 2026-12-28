// Converts a Japanese query typed in romaji to kana, so "taberu" finds たべる.
// It reads Hepburn, Kunrei-shiki and the spellings Japanese keyboards accept.

const vowels = "aiueo";
const isVowel = (c: string) => c !== "" && vowels.includes(c);

// Each consonant's row, in the order of `vowels`. An empty entry has no kana.
const rows: Record<string, string> = {
  "": "あいうえお",
  k: "かきくけこ",
  g: "がぎぐげご",
  s: "さしすせそ",
  z: "ざじずぜぞ",
  t: "たちつてと",
  d: "だぢづでど",
  n: "なにぬねの",
  h: "はひふへほ",
  b: "ばびぶべぼ",
  p: "ぱぴぷぺぽ",
  m: "まみむめも",
  y: "や\0ゆ\0よ",
  r: "らりるれろ",
  w: "わ\0\0\0を",
};

// Syllables a row and a vowel don't spell, and spellings of the rows above.
const extra: Record<string, string> = {
  shi: "し", chi: "ち", tsu: "つ", fu: "ふ", ji: "じ",
  si: "し", ti: "ち", tu: "つ", hu: "ふ", zi: "じ", di: "ぢ", du: "づ",
  wi: "うぃ", we: "うぇ",
  fa: "ふぁ", fi: "ふぃ", fe: "ふぇ", fo: "ふぉ",
  va: "ゔぁ", vi: "ゔぃ", vu: "ゔ", ve: "ゔぇ", vo: "ゔぉ",
  she: "しぇ", che: "ちぇ", je: "じぇ", thi: "てぃ", dhi: "でぃ",
};

// Contracted syllables: a row's i-kana and a small ya, yu or yo. "kya" is きゃ.
const small: Record<string, string> = { a: "ゃ", u: "ゅ", o: "ょ" };
const contracted: Record<string, string> = {
  ky: "き", gy: "ぎ", sh: "し", sy: "し", j: "じ", jy: "じ", zy: "じ", ch: "ち", cy: "ち", ty: "ち", dy: "ぢ",
  ny: "に", hy: "ひ", by: "び", py: "ぴ", my: "み", ry: "り",
};

const syllables = new Map<string, string>();
for (const [consonant, kana] of Object.entries(rows)) {
  [...vowels].forEach((vowel, i) => {
    if (kana[i] !== "\0") syllables.set(consonant + vowel, kana[i]!);
  });
}
for (const [romaji, kana] of Object.entries(extra)) syllables.set(romaji, kana);
for (const [onset, kana] of Object.entries(contracted)) {
  for (const [vowel, y] of Object.entries(small)) syllables.set(onset + vowel, kana + y);
}

const longest = Math.max(...[...syllables.keys()].map((k) => k.length));

/**
 * The hiragana `text` spells in romaji, or `undefined` when it holds anything
 * else or doesn't spell kana throughout. A doubled consonant is a small っ:
 * "kitte" is きって. "n" is ん before a consonant, at the end, or as "n'" or
 * "nn"; "m" is ん before b, m or p, as in "shimbun". "-" is the long mark ー.
 */
export function romajiToHiragana(text: string): string | undefined {
  const s = text.toLowerCase();
  if (!/^[a-z'-]+$/.test(s) || !/[aiueo]/.test(s)) return undefined;
  let out = "";
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    const next = s[i + 1] ?? "";
    if (c === "-") {
      out += "ー";
      i += 1;
      continue;
    }
    if (c === "n" && !isVowel(next) && next !== "y") {
      out += "ん";
      // "nn" or "n'" is one ん, unless the second n starts a syllable: "konnichiwa".
      const after = s[i + 2] ?? "";
      i += next === "'" || (next === "n" && !isVowel(after) && after !== "y") ? 2 : 1;
      continue;
    }
    if (c === "m" && next !== "" && "bmp".includes(next)) {
      out += "ん";
      i += 1;
      continue;
    }
    if (c === next && !isVowel(c) && c !== "n") {
      out += "っ";
      i += 1;
      continue;
    }
    // "tch" doubles ch, as "matcha" is まっちゃ.
    if (c === "t" && s.startsWith("ch", i + 1)) {
      out += "っ";
      i += 1;
      continue;
    }
    let matched = false;
    for (let length = Math.min(longest, s.length - i); length > 0; length--) {
      const kana = syllables.get(s.slice(i, i + length));
      if (kana) {
        out += kana;
        i += length;
        matched = true;
        break;
      }
    }
    if (!matched) return undefined;
  }
  return out;
}

/** The katakana spelling of hiragana: each code point moves to its katakana block. ー and other characters stay. */
export function hiraganaToKatakana(text: string): string {
  return text.replace(/[ぁ-ゖ]/g, (c) => String.fromCodePoint(c.codePointAt(0)! + 0x60));
}

/** Katakana as hiragana: the inverse of `hiraganaToKatakana`. Everything else is left as it is. */
export function katakanaToHiragana(text: string): string {
  return text.replace(/[ァ-ヶ]/g, (c) => String.fromCodePoint(c.codePointAt(0)! - 0x60));
}
