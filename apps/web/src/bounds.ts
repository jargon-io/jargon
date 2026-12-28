// The bound on a node's short lists: a word's senses, written forms and readings, a kanji's readings and a sentence's
// translations. A list of `listOver` rows or fewer is whole. A longer one is cut to its first `listFirst`, with how many
// it holds beside it, and `?<list>=all` answers them all: `?senses=all`, `?forms=all`, `?readings=all`, `?translations=all`, in the API
// and the page's URL. The server bounds what the dictionary read, for the API and the pages alike, and a story bounds a
// fixture from before the bound the same way.
import type { Character, CharacterReading, Entry, EntryForm, EntryParts, EntryReading, SentenceDetail } from "@jargon/db";

/** A list longer than this is cut. */
export const listOver = 20;
/** How many rows a cut list keeps. */
export const listFirst = 10;

const cut = <T>(list: T[], all: boolean): T[] => (all || list.length <= listOver ? list : list.slice(0, listFirst));

/** Whether a list of `total` rows shows only its first: `shown` of them. A response from before the bound has no total. */
export const isCut = (shown: number, total: number | undefined): boolean => total !== undefined && shown < total;

/** Whether a list long enough to cut shows every row, as `?<list>=all` asks. */
export const isWhole = (shown: number, total: number | undefined): boolean => total !== undefined && total > listOver && shown >= total;

/** The reading a written form's furigana show: the first that reads it. */
export function formReading(form: Pick<EntryForm, "text">, readings: EntryReading[]): string | undefined {
  return readings.find((r) => r.forms.includes(form.text))?.text;
}

/**
 * The written forms a word page lists: all but a form spelled as a reading of another form, which that form's furigana
 * show, as いそのかおり is 磯の香り's. A word written only in kana keeps its one form.
 */
export function listedForms(forms: EntryForm[], readings: EntryReading[]): EntryForm[] {
  // A form no reading spells: a kanji form, in Japanese.
  const unread = forms.filter((form) => !readings.some((r) => r.text === form.text));
  return forms.filter((form) => !unread.some((other) => other.text !== form.text && readings.some((r) => r.text === form.text && r.forms.includes(other.text))));
}

/** The reading text set by its tokens shows: each token's furigana, or its text where it has none. */
const tokensRead = (parts: EntryParts) => parts.tokens.map((t) => t.reading ?? t.text).join("");

/**
 * The readings a word page lists: those no furigana show, the headword's or a listed form's, as 日本's にっぽん, where
 * its furigana show にほん. A text set by its tokens shows the analyzer's readings. A reading spelled by the headword or
 * a listed form lists only for a restriction, and any reading for its tags.
 */
export function listedReadings(entry: Pick<Entry, "headword" | "reading" | "readings" | "tokenized">, forms: EntryForm[]): EntryReading[] {
  const tokenized = (text: string) => entry.tokenized?.find((t) => t.text === text);
  const read = (text: string, reading: string | undefined) => {
    const parts = tokenized(text);
    return parts ? tokensRead(parts) : reading;
  };
  const furigana = new Set(
    [{ text: entry.headword, reading: read(entry.headword, entry.reading) }, ...forms.map((form) => ({ text: form.text, reading: read(form.text, formReading(form, entry.readings)) }))]
      .filter(({ text, reading }) => reading !== undefined && reading !== text)
      .map(({ reading }) => reading),
  );
  const spelled = new Set([entry.headword, ...forms.map((form) => form.text)]);
  // Furigana show which form a reading belongs to, so a restriction they show says nothing more; its tags they don't show.
  return entry.readings.filter((r) => r.tags.length > 0 || (!furigana.has(r.text) && !(spelled.has(r.text) && !r.restricted)));
}

/**
 * Each form with the reading its row needs (`EntryForm.reading`): a kana form's is the one it spells, which carries its
 * tags, and any other form's the first that reads it.
 */
export function readForms(forms: EntryForm[], readings: EntryReading[]): EntryForm[] {
  return forms.map((form) => {
    const reading = readings.find((r) => r.text === form.text) ?? readings.find((r) => r.forms.includes(form.text));
    return reading ? { ...form, reading: { text: reading.text, tags: reading.tags } } : form;
  });
}

/**
 * A word as its API answers it, from every sense, form and reading the dictionary holds: its senses and the forms and
 * readings its page lists (`listedForms`, `listedReadings`), each list bounded, with its count. A listed form carries
 * the reading its row needs, since the listed readings leave out those the furigana show.
 */
export function boundEntry(entry: Entry, all: { senses?: boolean; forms?: boolean; readings?: boolean } = {}): Entry {
  const listed = listedForms(entry.forms, entry.readings);
  const readings = listedReadings(entry, listed);
  const forms = readForms(listed, entry.readings);
  const senses = entry.senses ?? [];
  return {
    ...entry,
    senses: cut(senses, all.senses ?? false),
    senseTotal: senses.length,
    forms: cut(forms, all.forms ?? false),
    formTotal: forms.length,
    readings: cut(readings, all.readings ?? false),
    readingTotal: readings.length,
  };
}

/**
 * A kanji as its API answers it. With more than `listOver` readings in all, each type keeps its first `listFirst`, the
 * readings most words read first and ties in the source's order, so a reading that is cut is one few words read. The
 * reading the words are narrowed to stays, and the readings keep the source's order. `readingTotals` counts each type's.
 */
export function boundCharacter(character: Character, all = false): Character {
  const types = [...new Set(character.readings.map((r) => r.type))];
  const ofType = (type: string) => character.readings.filter((r) => r.type === type);
  const ranked = (type: string) =>
    ofType(type)
      .map((r, i) => ({ r, i }))
      .sort((a, b) => (b.r.words ?? 0) - (a.r.words ?? 0) || a.i - b.i)
      .map(({ r }) => r);
  const whole = all || character.readings.length <= listOver;
  const first = new Set(types.flatMap((type) => ranked(type).slice(0, listFirst)));
  const kept = (r: CharacterReading) => whole || first.has(r) || (r.type !== "nanori" && r.text === character.reading);
  return {
    ...character,
    readings: character.readings.filter(kept),
    readingTotals: Object.fromEntries(types.map((type) => [type, ofType(type).length])),
  };
}

/** A sentence as its API answers it: its translations bounded, the best first, with their count. */
export function boundSentence(sentence: SentenceDetail, all = false): SentenceDetail {
  return { ...sentence, translations: cut(sentence.translations, all), translationTotal: sentence.translations.length };
}

/** A path with `?<param>=<value>` set, or left out with no value. Its other parameters stay. */
export function paramHref(path: string, param: string, value?: string): string {
  const [base, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  if (value === undefined) params.delete(param);
  else params.set(param, value);
  const search = params.toString();
  return search ? `${base}?${search}` : base!;
}
