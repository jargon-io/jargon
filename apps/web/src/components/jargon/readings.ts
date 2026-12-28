// Which of a character's readings a word uses, guessed from the kana alone. The dataset doesn't link a word's reading
// to its characters' readings, so this is a heuristic: it finds the reading's kana in the word's
// reading, allowing the two sound changes that hide most of them, rendaku (か to が) and gemination (がく to がっ).

const voiced: Record<string, string> = Object.fromEntries(
  [..."かきくけこさしすせそたちつてとはひふへほ"].map((c) => [c, String.fromCharCode(c.charCodeAt(0) + 1)]),
);

/** Katakana as hiragana: on readings are written in katakana, word readings in hiragana. */
export function toHiragana(text: string): string {
  return text.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

/** The kana a reading can show up as inside a word: as written, voiced, and with a final く, つ, ち or き doubled as っ. */
export function readingShapes(reading: string): string[] {
  // A kun reading's okurigana after the `.` is in the word's own kana, not the character's; `-` marks a prefix or suffix.
  const stem = toHiragana(reading.split(".")[0]!.replaceAll("-", ""));
  if (!stem) return [];
  const shapes = new Set([stem]);
  const first = voiced[stem[0]!];
  if (first) shapes.add(first + stem.slice(1));
  for (const shape of [...shapes]) {
    if (shape.length > 1 && "くつちき".includes(shape.at(-1)!)) shapes.add(`${shape.slice(0, -1)}っ`);
  }
  return [...shapes];
}

/**
 * Words grouped under the first reading whose kana their reading holds, every reading in the order given, with or
 * without words. Where the character starts the word's form, its reading must start the word's reading; elsewhere
 * it must come after the first kana, so a later character's kana isn't taken for it. A word with no reading of its
 * own uses its headword's kana. Words that match none go last, under `undefined`.
 */
export function wordsByReading<W extends { reading?: string; headword: string; form?: string }>(
  character: string,
  readings: string[],
  words: W[],
): { reading?: string; words: W[] }[] {
  const groups = readings.map((reading) => ({ reading: reading as string | undefined, shapes: readingShapes(reading), words: [] as W[] }));
  const other: W[] = [];
  for (const word of words) {
    const kana = toHiragana(word.reading ?? word.headword);
    const first = (word.form ?? word.headword).startsWith(character);
    const fits = (shape: string) => (first ? kana.startsWith(shape) : kana.indexOf(shape, 1) > 0);
    const group = groups.find((g) => g.shapes.some(fits));
    (group?.words ?? other).push(word);
  }
  const listed = groups.map(({ reading, words }) => ({ reading, words }));
  return other.length > 0 ? [...listed, { reading: undefined, words: other }] : listed;
}
