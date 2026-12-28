// The furigana a sentence shows over a token: the reading its word's page reads it by, unless the sentence decides it
// (rule R4 of `docs/readings-in-sentences.md`). The analyzer reads 日本 as にっぽん in nearly every sentence,
// whatever the sentence, while the word's page heads it with にほん; it reads 二つ as ふたつ and 記念碑 as きねんひ, which
// the word's first reading would get wrong.

import { toHiragana } from "./readings.ts";

/** A token as the rule reads it: its text, the analyzer's reading and part of speech, and its form's readings. */
export interface ReadingToken {
  text: string;
  reading?: string;
  pos?: string;
  /** The kana readings of its word's written form that the token spells whole, in the dictionary's order. */
  formReadings?: string[];
  /** The readings its text has as a word on its own, which split a linked run's reading over its tokens. */
  ownReadings?: string[];
}

// Each kana and the same kana voiced, by a dakuten or a handakuten.
const voicing = new Set(
  [..."かきくけこさしすせそたちつてとはひふへほはひふへほ"].map((plain, i) => plain + "がぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽ"[i]),
);

/** Whether `reading` is `first` with its first kana voiced: がわ for かわ, ばん for はん. */
function voiced(reading: string, first: string): boolean {
  return reading.length > 0 && reading.slice(1) === first.slice(1) && voicing.has(first[0]! + reading[0]!);
}

/** Whether a token is part of a longer word: a noun or a prefix before it, or a suffix or a counter after it. */
function inCompound(previous: ReadingToken | undefined, next: ReadingToken | undefined): boolean {
  const before = previous?.pos ?? "";
  const after = next?.pos ?? "";
  return before.startsWith("名詞") || before.startsWith("接頭辞") || after.startsWith("接尾辞") || after.includes("助数詞");
}

/** Whether the analyzer read `token` as a reading of its form other than the first: the tokens the rule may change. */
export function readsAnother({ reading, formReadings = [] }: ReadingToken): boolean {
  if (reading === undefined || formReadings.length < 2) return false;
  const [first, ...others] = formReadings.map(toHiragana);
  const analyzer = toHiragana(reading);
  return analyzer !== first && others.includes(analyzer);
}

/** Whether the rule needs `token`'s neighbours: it read as another reading of its form, the first one voiced. */
export function needsNeighbours(token: ReadingToken): boolean {
  return readsAnother(token) && voiced(toHiragana(token.reading!), toHiragana(token.formReadings![0]!));
}

/**
 * The reading a sentence shows over `token`, between `previous` and `next`. Where the analyzer read the token as
 * another reading of the same form, a form of two or more characters shows its first reading, unless the analyzer's
 * is the first one voiced inside a compound; a form of one character keeps the analyzer's, unless it is the first one
 * voiced and stands alone. Every other token keeps the analyzer's reading.
 */
export function shownReading(token: ReadingToken, previous?: ReadingToken, next?: ReadingToken): string | undefined {
  const { reading, formReadings = [] } = token;
  if (reading === undefined || !readsAnother(token)) return reading;
  const first = toHiragana(formReadings[0]!);
  const analyzer = toHiragana(reading);
  const voicedHere = voiced(analyzer, first);
  const compound = inCompound(previous, next);
  const showFirst = [...token.text].length > 1 ? !(voicedHere && compound) : voicedHere && !compound;
  return showFirst ? first : reading;
}

/**
 * A run of a sentence's tokens that reads as one word, from `position` for `length` tokens: a compound or name they
 * are linked to, a word or name their text spells, or the reading in brackets after them. `readings` are the readings
 * the run may take, the likeliest first.
 */
export interface ReadingRun {
  position: number;
  length: number;
  readings: string[];
}

const kana = /[\p{Script=Hiragana}\p{Script=Katakana}ー]/u;

// A token's text as its reading must spell it: a run of kana spells itself, and a run of anything else at least one kana.
function pieces(text: string): string[] {
  return [...text].reduce<string[]>((all, c) => {
    const k = kana.test(c) ? toHiragana(c) : "";
    const last = all.at(-1);
    if (last !== undefined && (last === "" ? k === "" : k !== "")) all[all.length - 1] = last + k;
    else all.push(k);
    return all;
  }, []);
}

// The fewest kana a token's pieces spell: a run of kana itself, and anything else one.
const fewest = (pieces: string[]) => pieces.reduce((n, p) => n + Math.max(p.length, 1), 0);

// Every way `reading` splits over tokens of the given pieces, each part one token's reading, while `budget` lasts: each
// step of the search spends one. `after` is the fewest kana the tokens after each spell.
function* splits(tokens: string[][], reading: string, budget: { left: number }, after: number[], token = 0, at = 0): Generator<string[]> {
  if (--budget.left < 0) return;
  if (token === tokens.length) {
    if (at === reading.length) yield [];
    return;
  }
  const final = token === tokens.length - 1;
  for (const [part, end] of tokenParts(tokens[token]!, reading, at, budget, reading.length - after[token]!, final)) {
    if (budget.left < 0) return;
    for (const rest of splits(tokens, reading, budget, after, token + 1, end)) yield [part, ...rest];
  }
}

// Each part of `reading` from `at` that a token of `pieces` may read, ending by `last`, or at it when `final`, with
// where it ends.
function* tokenParts(pieces: string[], reading: string, at: number, budget: { left: number }, last: number, final: boolean, piece = 0): Generator<[string, number]> {
  if (--budget.left < 0) return;
  if (piece === pieces.length) {
    yield ["", at];
    return;
  }
  const spelled = pieces[piece]!;
  const most = last - fewest(pieces.slice(piece + 1));
  const [from, to] = spelled !== "" ? (reading.startsWith(spelled, at) ? [at + spelled.length, at + spelled.length] : [1, 0])
    : final && piece === pieces.length - 1 ? [last, last] : [at + 1, most];
  for (let end = Math.max(from, at + 1); end <= to; end++) {
    if (budget.left < 0) return;
    for (const [rest, stop] of tokenParts(pieces, reading, end, budget, last, final, piece + 1)) yield [reading.slice(at, end) + rest, stop];
  }
}

// Whether changing the tokens at `a` keeps more of the run as it read than changing those at `b`: fewer of them, then
// later ones. A compound's last parts are the ones it reads another way: 山 in 高野山, 物 in 縁起物.
function keepsMore(a: number[], b: number[]): number {
  if (a.length !== b.length) return a.length - b.length;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i]! - a[i]!;
  return 0;
}

// The most steps a run's splits are searched in: a long bracketed reading over many tokens splits too many ways to choose.
const mostSteps = 20_000;

/**
 * The readings `tokens` show as a run that reads as one word, from the readings they show now: unchanged when those
 * spell one of `readings`, and otherwise the split of the reading that changes the fewest tokens, then the latest,
 * then the likeliest reading. Unchanged too where no reading splits over the tokens, or where two splits of one reading
 * change the same tokens to different readings.
 */
export function runReadings(tokens: ReadingToken[], shown: (string | undefined)[], readings: string[]): (string | undefined)[] {
  const now = tokens.map((t, i) => toHiragana(shown[i] ?? t.text));
  const candidates = readings.map(toHiragana);
  if (candidates.includes(now.join("")) || tokens.length > 8) return shown;
  const spelled = tokens.map((t) => pieces(t.text));
  const own = tokens.map((t) => t.ownReadings?.map(toHiragana));
  let best: { split: string[]; changed: number[]; voicings: number; order: number } | undefined;
  let tied = false;
  const budget = { left: mostSteps };
  const after = spelled.map(() => 0);
  for (let i = spelled.length - 2; i >= 0; i--) after[i] = after[i + 1]! + fewest(spelled[i + 1]!);
  candidates.forEach((reading, order) => {
    for (const split of splits(spelled, reading, budget, after)) {
      // A later part that voices the token's reading, as でら for 寺's てら in 清水寺, keeps it: a compound voices its
      // later parts. So does a part its text reads on its own, as くおん for 久遠 in 久遠寺, and a surname that takes the
      // の a name's reading holds and its text doesn't: 源 + 成雅 read みなもとの + なりまさ. Of two splits of one reading
      // that keep the same tokens, the one that changes fewer that way wins.
      const voicing = (part: string, i: number) =>
        part !== now[i] && ((i > 0 && voiced(part, now[i]!)) || (own[i]?.includes(part) ?? false) ||
          (i < tokens.length - 1 && (tokens[i]!.pos?.includes("人名-姓") ?? false) && part === `${now[i]}の`));
      const changed = split.flatMap((part, i) => (part === now[i] || voicing(part, i) ? [] : [i]));
      const voicings = split.filter(voicing).length;
      const better = best === undefined ? -1 : keepsMore(changed, best.changed) || order - best.order || voicings - best.voicings;
      if (better < 0) [best, tied] = [{ split, changed, voicings, order }, false];
      else if (better === 0 && split.some((part, i) => part !== best!.split[i])) tied = true;
    }
  });
  if (best === undefined || tied || budget.left < 0) return shown;
  const { split } = best;
  // A token that spells itself, or reads as it did, keeps what it showed: コウヤ stays as written.
  return tokens.map((t, i) => (spelled[i]!.every((p) => p !== "") || split[i] === now[i] ? shown[i] : split[i]));
}

/**
 * The readings a sentence shows over its tokens, in order: each token's (`shownReading`), then each of `runs` in turn
 * read as one word (`runReadings`), a later run over an earlier one.
 */
export function shownReadings(tokens: ReadingToken[], runs: ReadingRun[] = []): (string | undefined)[] {
  const shown = tokens.map((token, i) => shownReading(token, tokens[i - 1], tokens[i + 1]));
  for (const { position, length, readings } of runs) {
    const end = position + length;
    shown.splice(position, length, ...runReadings(tokens.slice(position, end), shown.slice(position, end), readings));
  }
  return shown;
}

const han = /\p{Script=Han}/u;
const longestSpelled = 4;

/** How far from a token the tokens that decide its reading reach: a run it's in, and the tokens either side of that. */
export const runReach = 2 * longestSpelled - 1;

/** Whether `text` holds a kanji. */
export const hasKanji = (text: string) => han.test(text);

// The parts of speech a word the analyzer split into nouns is made of: 高野 + 山, 縁起 + 物. A verb or a particle beside a
// noun is another word: 夜 + 見 in 夜見たよ isn't よみ.
const nounParts = /^(名詞|接頭辞|接尾辞)/;

/**
 * Whether a token may be part of a run its text spells: a noun, a prefix or a suffix that holds a kanji and isn't a
 * number. 二 + 人 inside 十二人 isn't ふたり.
 */
export const mayBeSpelled = (token: { text: string; pos?: string }) =>
  hasKanji(token.text) && nounParts.test(token.pos ?? "") && !token.pos!.includes("数詞");

/**
 * Whether a run's tokens may read as a name: the analyzer read one of them as a name, and none is a suffix. 春 + 桜
 * isn't はるお, and 森 + 氏 is Mr. Mori, not もりうじ.
 */
export const mayReadAsName = (tokens: { pos?: string }[]) =>
  tokens.some((t) => t.pos?.includes("固有名詞")) && !tokens.some((t) => t.pos?.startsWith("接尾辞"));

// A reading with its long o and u made short, as a name's romanization writes them: さとう and さと, おおの and おの,
// ゆうこ and ゆこ. A long e or i stays: Keiko writes it.
const shortVowels = (reading: string) =>
  toHiragana(reading).replace(/([おこごそぞとどのほぼぽもよろょ])[うお]/g, "$1").replace(/([うくぐすずつづぬふぶぷむゆるゅ])う/g, "$1");

/**
 * Whether a token linked to a name reads as the name's `readings` already, or as one of them with its long vowels
 * shortened: a name linked by its romanization can't tell さとう from さと, and the analyzer's さとう stands.
 */
export function readsAsItsName(reading: string | undefined, readings: string[]): boolean {
  if (reading === undefined) return false;
  const analyzer = toHiragana(reading);
  return readings.some((r) => toHiragana(r) === analyzer || shortVowels(r) === shortVowels(analyzer));
}

/**
 * The runs of two to four tokens whose text may spell one word or name, longest first, then left to right: each token
 * may be spelled (`mayBeSpelled`), none is beside a number or at a position in `covered`, the first isn't a suffix and
 * the last isn't a prefix. 食事 + 中 + 本 isn't 中本.
 */
export function spelledRuns(tokens: { text: string; pos?: string }[], covered: ReadonlySet<number> = new Set()): { position: number; length: number }[] {
  const runs: { position: number; length: number }[] = [];
  const numeral = (i: number) => tokens[i]?.pos?.includes("数詞") ?? false;
  for (let length = longestSpelled; length >= 2; length--) {
    for (let position = 0; position + length <= tokens.length; position++) {
      const inside = Array.from({ length }, (_, k) => position + k);
      const ends = !tokens[position]!.pos?.startsWith("接尾辞") && !tokens[position + length - 1]!.pos?.startsWith("接頭辞");
      if (ends && inside.every((i) => mayBeSpelled(tokens[i]!) && !covered.has(i)) && !numeral(position - 1) && !numeral(position + length)) runs.push({ position, length });
    }
  }
  return runs;
}

/** The runs that read as one word, of `runs` as `spelledRuns` orders them: each that overlaps none taken before it. */
export function claimed<Run extends { position: number; length: number }>(runs: Run[]): Run[] {
  const taken = new Set<number>();
  return runs.filter(({ position, length }) => {
    const inside = Array.from({ length }, (_, k) => position + k);
    if (inside.some((i) => taken.has(i))) return false;
    for (const i of inside) taken.add(i);
    return true;
  });
}

/**
 * The reading a bracketed gloss gives, from its tokens: the kana after the opening bracket, up to the closing one. A
 * reading that leads a list in its brackets, 長者（ちょうじゃ、ちょうしゃ）, is a gloss without its close, and reads to its end.
 */
export function glossReading(tokens: { text: string; pos?: string }[]): string {
  const last = tokens.at(-1);
  const closed = tokens.length > 1 && last !== undefined && (last.pos?.startsWith("補助記号-括弧閉") || /^[)）\]］」』]$/u.test(last.text));
  return tokens.slice(1, closed ? -1 : undefined).map((t) => t.text).join("");
}

/** The runs no longer run holds: a run inside a longer one reads as the longer one, ８日 inside １８日 isn't ようか. */
export function outermost<Run extends { position: number; length: number }>(runs: Run[]): Run[] {
  return runs.filter((r) => !runs.some((o) => o.length > r.length && o.position <= r.position && r.position + r.length <= o.position + o.length));
}
