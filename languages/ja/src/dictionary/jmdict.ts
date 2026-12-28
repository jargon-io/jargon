import type { Db } from "@jargon/build";
import { type LexicalEntry, type LexiconRows, restrictedIds } from "./lexicon.ts";
import { pins, recordDictionary } from "./pins.ts";

export interface JmdictFile {
  dictDate: string;
  tags: Record<string, string>;
  words: (LexicalEntry & { sense: JmdictSense[] })[];
}

interface JmdictSense {
  partOfSpeech: string[];
  appliesToKanji: string[];
  appliesToKana: string[];
  related: unknown[];
  antonym: unknown[];
  field: string[];
  dialect: string[];
  misc: string[];
  info: string[];
  languageSource: unknown[];
  gloss: { lang: string; type: string | null; text: string }[];
}

export async function ingestJmdict(
  db: Db, rows: LexiconRows, file: JmdictFile, onForm: (id: number, text: string) => void,
): Promise<void> {
  const source = pins.jmdict.id;
  await recordDictionary(db, pins.jmdict, file.dictDate);
  for (const [code, description] of Object.entries(file.tags)) rows.add("tag", source, code, description);

  for (const [index, word] of file.words.entries()) {
    if (index && index % 15_000 === 0) await rows.flush(db);
    const { id, kanji, kana, forms } = rows.entry(source, word, "word", onForm);
    const common = word.kanji.find((form) => form.common) ?? word.kana.find((form) => form.common);
    if (common) rows.add("lexeme_frequency", source, id, "common", 1, forms.get(common.text)!);
    word.sense.forEach((sense, position) => {
      const data = Object.fromEntries(Object.entries({
        info: sense.info, related: sense.related, antonym: sense.antonym, languageSource: sense.languageSource,
      }).filter(([, values]) => values.length));
      const senseId = rows.sense(source, id, position, data);
      for (const [kind, tags] of Object.entries({
        pos: sense.partOfSpeech, field: sense.field, dialect: sense.dialect, usage: sense.misc,
      })) {
        for (const tag of new Set(tags)) rows.add("sense_tag", source, senseId, kind, tag);
      }
      if (!sense.appliesToKanji.includes("*")) {
        for (const form of restrictedIds(sense.appliesToKanji, kanji, `JMdict ${word.id}`)) {
          rows.add("sense_form", source, id, senseId, form);
        }
      }
      if (!sense.appliesToKana.includes("*")) {
        for (const reading of restrictedIds(sense.appliesToKana, kana, `JMdict ${word.id}`)) {
          rows.add("sense_reading", source, id, senseId, reading);
        }
      }
      sense.gloss.forEach(({ lang, type, text }, i) => rows.gloss(source, senseId, i, lang, type, text));
    });
  }
  await rows.flush(db);
}
