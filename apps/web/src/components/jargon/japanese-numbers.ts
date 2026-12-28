import type { SentenceToken } from "../../api.ts";

const digits = "〇一二三四五六七八九";
const largeUnits = new Map([["京", 10n ** 16n], ["兆", 10n ** 12n], ["億", 10n ** 8n], ["万", 10n ** 4n]]);
const variants = new Map([["零", "〇"], ["壱", "一"], ["弐", "二"], ["参", "三"], ["拾", "十"], ["萬", "万"]]);
const numeral = "[0-9０-９〇零一二三四五六七八九壱弐参十拾百千万萬億兆京]";
const numeralToken = new RegExp(`^${numeral}+$`, "u");
const endsInNumeral = new RegExp(`${numeral}$`, "u");
const startsWithNumeral = new RegExp(`^${numeral}`, "u");
const arabic = /^[0-9０-９]+$/u;
const separator = "[.,．，・点/／⁄:：_＿‐‑–—−ー〜～+＋－-]";
const connector = `(?:${separator}|分の)`;
const beforeExpression = new RegExp(`${numeral}\\s*${connector}\\s*$`, "u");
const afterExpression = new RegExp(`^\\s*${connector}\\s*${numeral}`, "u");
const leadingDecimal = /(?:^|[\s(（])[.．]$/u;
const pointToken = /^[.．][0-9０-９]*$/u;
const openBoundary = /[\s\p{Ps}\p{Pi}、:：]$/u;
const japaneseText = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ーｰ]$/u;
const beforeDecimalSuffix = new RegExp(`${numeral}\\s*(?:[:：]\\s*)?$`, "u");
const mixedQuantitySuffix = /^[万萬億兆京][0-9０-９]/u;
const predicatePos = /^(?:動詞|助動詞|形容詞|形状詞)(?:-|$)/u;
const beforeIdentifier = /(?:\p{Script=Latin}|[#＃〒_＿+＋−－-]|[NＮ][oｏ][.．]|マイナス)$/u;
const afterIdentifier = /^(?:\p{Script=Latin}|[_＿])/u;
const unresolvedQuantity = /^[何幾数數]$/u;
const numberPos = "名詞-数詞";
const minusSign = /^[-－−]$/u;
// Before a minus sign: a sentence's start, an opening, a comma, an equals sign, or kana or a kanji word that isn't a
// count or a number. A number before it, with or without its unit, makes the sign a range's dash, as in 62度-68度.
const beforeSign = /(?:^|[\s\p{Ps}\p{Pi}、，,:：=＝]|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])$/u;
const beforeRange = new RegExp(`${numeral}[^\\S\\n]*(?:[℃℉]|°[CFＣＦ]?|度)?[^\\S\\n]*$`, "u");
const countPos = /数詞|助数詞/u;
// A dash before a count can start a list item, so a sign counts only before a temperature.
const temperature = /^(?:[℃℉°]|度(?!目))/u;

// Within one group of four places, unit markers descend. Only positional notation uses zeroes.
function kanjiGroup(text: string): bigint | undefined {
  const places = /^(?:([一二三四五六七八九]?)千)?(?:([一二三四五六七八九]?)百)?(?:([一二三四五六七八九]?)十)?([一二三四五六七八九])?$/u.exec(text);
  if (!places || !text) return undefined;
  const [, thousands, hundreds, tens, ones] = places;
  const coefficient = (digit: string | undefined) => digit === undefined ? 0n : digit === "" ? 1n : BigInt(digits.indexOf(digit));
  return coefficient(thousands) * 1000n + coefficient(hundreds) * 100n + coefficient(tens) * 10n + coefficient(ones);
}

function kanjiValue(surface: string): string | undefined {
  const text = [...surface].map((ch) => variants.get(ch) ?? ch).join("");
  if (/^[〇一二三四五六七八九]+$/u.test(text)) {
    // Two nonzero digits can be an approximate range, as 五六人 for five or six people.
    if (text.length > 1 && (text.startsWith("〇") || (text.length === 2 && !text.includes("〇")))) return undefined;
    return [...text].map((ch) => digits.indexOf(ch)).join("");
  }
  if (largeUnits.has(text)) return largeUnits.get(text)!.toString();
  const groups = text.split(/([京兆億万])/u);
  let total = 0n;
  let previous: bigint | undefined;
  for (let i = 0; i < groups.length - 1; i += 2) {
    const value = kanjiGroup(groups[i]!);
    const unit = largeUnits.get(groups[i + 1]!)!;
    if (value === undefined || (previous !== undefined && unit >= previous)) return undefined;
    total += value * unit;
    previous = unit;
  }
  const rest = groups.at(-1)!;
  const value = rest === "" ? 0n : kanjiGroup(rest);
  return value === undefined ? undefined : (total + value).toString();
}

export interface JapaneseNumber {
  start: number;
  end: number;
  value?: string;
}

/** Whole numbers with their value, and leading-point decimals with their spelling only. Bounds are inclusive. */
export function japaneseNumbers(tokens: readonly SentenceToken[]): JapaneseNumber[] {
  const numbers: JapaneseNumber[] = [];
  for (let start = 0; start < tokens.length;) {
    const first = tokens[start]!.text;
    if (pointToken.test(first)) {
      let next = start + 1;
      while (next < tokens.length && arabic.test(tokens[next]!.text)) next++;
      if (first.length > 1 || next > start + 1) {
        const before = tokens.slice(Math.max(0, start - 5), start).map((token) => token.text).join("");
        const after = tokens.slice(next, next + 5).map((token) => token.text).join("");
        const digits = first.slice(1) + tokens.slice(start + 1, next).map((token) => token.text).join("");
        // In the corpus a point can separate a book title from a volume, edition or publication year.
        const citation = /^(?:版|』)/u.test(after) || (/^年/u.test(after) && /^[12][0-9]{3}$/u.test(digits.normalize("NFKC")));
        // A point can end a sentence immediately before a count, as in である.3月.
        const countAfterPredicate = tokens[next]?.pos?.includes("助数詞") && predicatePos.test(tokens[start - 1]?.pos ?? "");
        const leading = !before || openBoundary.test(before) || (japaneseText.test(before) && !citation && !countAfterPredicate);
        // A scale marker followed by more digits continues the quantity, as in 例.5万3,000石.
        if (leading && !beforeDecimalSuffix.test(before) && !afterExpression.test(after)
          && !afterIdentifier.test(after) && !mixedQuantitySuffix.test(after)) {
          numbers.push({ start, end: next - 1 });
          start = next;
          continue;
        }
      }
    }
    if (!numeralToken.test(first)) {
      start++;
      continue;
    }
    let next = start + 1;
    while (next < tokens.length && numeralToken.test(tokens[next]!.text)) next++;
    const run = tokens.slice(start, next);
    const surface = run.map((token) => token.text).join("");
    // A minus sign alone at a word boundary before the digits and a temperature makes them negative, as in －１０℃.
    const sign = start - 1;
    const signContext = tokens.slice(Math.max(0, sign - 5), sign).map((token) => token.text).join("");
    const signed = minusSign.test(tokens[sign]?.text ?? "") && temperature.test(tokens.slice(next, next + 2).map((token) => token.text).join(""))
      && !countPos.test(tokens[sign - 1]?.pos ?? "") && beforeSign.test(signContext) && !beforeRange.test(signContext);
    const before = signed ? signContext : tokens.slice(Math.max(0, start - 5), start).map((token) => token.text).join("");
    const after = tokens.slice(next, next + 5).map((token) => token.text).join("");
    const bounds = { start: signed ? sign : start, end: next - 1 };
    start = next;
    // Fractions, decimals and identifiers can contain standalone numeral tokens.
    if (beforeExpression.test(before) || afterExpression.test(after) || leadingDecimal.test(before) || beforeIdentifier.test(before) || afterIdentifier.test(after)) continue;
    if (unresolvedQuantity.test(tokens[bounds.start - 1]?.text ?? "") || unresolvedQuantity.test(tokens[next]?.text ?? "")) continue;
    // A token can include unsupported notation or a fragment of the same numeral at its edge.
    if (endsInNumeral.test(before) || startsWithNumeral.test(after)) continue;
    if (tokens[bounds.start - 1]?.pos === numberPos || tokens[next]?.pos === numberPos) continue;
    let value: string | undefined;
    if (arabic.test(surface)) {
      const digits = surface.normalize("NFKC");
      if (!/^0[0-9]/u.test(digits) && run.every((token) => token.pos === undefined || token.pos === numberPos)) value = digits;
    } else if (run.every((token) => token.pos === numberPos)) {
      value = kanjiValue(surface);
    }
    // A sign before zero would say nothing, and is more likely a dash.
    if (value !== undefined && !(signed && value === "0")) numbers.push({ ...bounds, value: signed ? `-${value}` : value });
  }
  return numbers;
}
