import type { Db } from "@jargon/build";
import type { LexicalEntry, LexiconRows } from "./lexicon.ts";
import { pins, recordDictionary } from "./pins.ts";

export interface JmnedictFile {
  dictDate: string;
  tags: Record<string, string>;
  words: (LexicalEntry & {
    translation: { type: string[]; related: unknown[]; translation: { lang: string; text: string }[] }[];
  })[];
}

export async function ingestJmnedict(db: Db, rows: LexiconRows, file: JmnedictFile): Promise<void> {
  const source = pins.jmnedict.id;
  await recordDictionary(db, pins.jmnedict, file.dictDate);
  for (const [code, description] of Object.entries(file.tags)) rows.add("tag", source, code, description);

  for (const [index, name] of file.words.entries()) {
    if (index && index % 15_000 === 0) await rows.flush(db);
    const { id } = rows.entry(source, name, "name");
    name.translation.forEach(({ type, related, translation }, position) => {
      const sense = rows.sense(source, id, position, related.length ? { related } : {});
      for (const code of new Set(type)) rows.add("sense_tag", source, sense, "name-type", code);
      translation.forEach(({ lang, text }, i) => rows.gloss(source, sense, i, lang, null, text));
    });
  }
  await rows.flush(db);
}
