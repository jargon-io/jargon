// A Japanese token's UniDic conjugation form in plain English, or the token that completes its stem.

// The names of UniDic's conjugation forms in plain English, by the form's first part: 連用形-促音便 is 連用形.
const formNames: Record<string, string> = {
  語幹: "stem",
  未然形: "irrealis form",
  意志推量形: "volitional form",
  連用形: "continuative form",
  終止形: "plain form",
  連体形: "form before a noun",
  仮定形: "conditional form",
  已然形: "conditional form",
  命令形: "imperative",
};

// Forms that are a stem the next token completes: 連用形 before た, 未然形 before ない, 仮定形 before ば.
const stemForms = new Set(["連用形", "未然形", "仮定形", "已然形"]);

// The particles that complete a stem: て and で of the て-form, ば of the conditional, and the like. Not は or も, which
// sit between a stem and its ending: で in ではない is the copula's continuative form, not だ before は.
const endings = new Set(["て", "で", "ては", "ても", "でも", "ちゃ", "じゃ", "ば", "たり", "だり", "ながら", "つつ"]);

/** How a token inflects its word, for a page: the form's name, or the token it's a stem for. */
export interface Inflection {
  /** The form's name in plain English: `continuative form`. */
  form: string;
  /** The next token's text, when the token is a stem for it: た after なっ. */
  before?: string;
}

/**
 * How a token in the conjugation form `form` inflects its word, or undefined for a plain form, which is the word's
 * dictionary form, and for a word that doesn't inflect. `next` is the token after it: when the token is a stem and
 * the next is an auxiliary (JMdict's `aux`) or a particle that completes it (`prt`, in `endings`), the token is its word
 * before the next. A short causative of its word (`shortCausative`) is its word's causative form, in any of its own
 * forms: 行かさ before れ, of 行く.
 */
export function inflection(form: string | undefined, next?: { text: string; pos: readonly string[] }, causative = false): Inflection | undefined {
  if (!form) return undefined;
  const head = form.split("-")[0]!;
  if (head === "終止形" && !causative) return undefined;
  const name = causative ? "causative form" : (formNames[head] ?? "form");
  const completes = next && (next.pos.some((p) => p.startsWith("aux")) || (endings.has(next.text) && next.pos.includes("prt")));
  if (stemForms.has(head) && completes) return { form: name, before: next.text };
  return { form: name };
}

// The short causative: a godan verb's irrealis stem with す, 行か + す, or an ichidan verb's stem with さす,
// 食べ + さす. UniDic reads 行かさ in 行かされた as a verb of its own, 行かす, which no dictionary lists, and inflects
// it as a godan verb in す: さ, し, す, せ, そ. Each irrealis stem by its dictionary form's last kana.
const irrealisStems: Record<string, string> = { う: "わ", く: "か", ぐ: "が", す: "さ", つ: "た", ぬ: "な", ぶ: "ば", む: "ま", る: "ら" };
// JMdict's part of speech for a godan verb by its last kana: v5k-s, 行く, is a v5k.
const godanPos: Record<string, string> = { う: "v5u", く: "v5k", ぐ: "v5g", す: "v5s", つ: "v5t", ぬ: "v5n", ぶ: "v5b", む: "v5m", る: "v5r" };
const kanaShift = (text: string, from: Record<string, string>, to: Record<string, string>) => {
  const last = text.at(-1)!;
  const key = Object.keys(from).find((k) => from[k] === last);
  return key === undefined ? undefined : text.slice(0, -1) + to[key]!;
};

/**
 * The verbs a short causative's dictionary form may be the causative of, each with its reading (from `reading`, the
 * causative's, in hiragana; "" for none) and the JMdict part of speech it must have: 行かす is 行く's, a v5k; 食べさす
 * 食べる's, a v1, or 食べす's, were there one. A dictionary form that isn't a stem and す gives none.
 */
export function causativeSources(base: string, reading: string): { verb: string; reading: string; pos: string }[] {
  if (!base.endsWith("す") || base.length < 3) return [];
  const stem = base.slice(0, -1);
  const stemReading = reading.endsWith("す") ? reading.slice(0, -1) : "";
  const identity = Object.fromEntries(Object.keys(irrealisStems).map((k) => [k, k]));
  const out: { verb: string; reading: string; pos: string }[] = [];
  const godan = kanaShift(stem, irrealisStems, identity);
  if (godan !== undefined) {
    out.push({ verb: godan, reading: stemReading ? (kanaShift(stemReading, irrealisStems, identity) ?? "") : "", pos: godanPos[godan.at(-1)!]! });
  }
  if (stem.endsWith("さ") && stem.length > 1) out.push({ verb: `${stem.slice(0, -1)}る`, reading: stemReading ? `${stemReading.slice(0, -1)}る` : "", pos: "v1" });
  return out;
}

/**
 * Whether a token, `text` read `reading` and inflected as `inflectionClass`, is a short causative of the word written
 * `headword` and read `wordReading`: a godan verb in す whose text is the word's causative stem and one of す's kana, or
 * whose reading is the word's reading's. 行かさ is 行く's, and so is 往かさ, read いかさ; 話さ is 話す's own irrealis
 * form, and 愛さ 愛する's.
 */
export function shortCausative(
  token: { text: string; reading?: string },
  inflectionClass: string | undefined,
  word: { headword: string; reading?: string },
): boolean {
  if (!inflectionClass?.startsWith("五段-サ行")) return false;
  const kana = (text: string) => text.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const pairs: [string, string][] = [[token.text, word.headword]];
  // A token in kana has no reading of its own: its text is its reading.
  if (word.reading) pairs.push([kana(token.reading ?? token.text), kana(word.reading)]);
  return pairs.some(([text, dictionary]) => {
    if (dictionary.length < 2 || !/[さしすせそ]$/.test(text)) return false;
    const stem = text.slice(0, -1);
    const godan = irrealisStems[dictionary.at(-1)!];
    return (godan !== undefined && stem === dictionary.slice(0, -1) + godan) || (dictionary.endsWith("る") && stem === `${dictionary.slice(0, -1)}さ`);
  });
}
