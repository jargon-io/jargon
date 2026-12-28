import { buildPack, fetchPinned, readArchiveJson, type Db, type PackManifest } from "@jargon/build";
import { formCharacters } from "./form-characters.ts";
import { ingestJmdict, type JmdictFile } from "./jmdict.ts";
import { ingestJmnedict, type JmnedictFile } from "./jmnedict.ts";
import { ingestKanjidic2, type Kanjidic2File } from "./kanjidic2.ts";
import { LexiconRows } from "./lexicon.ts";
import { license, pins, release } from "./pins.ts";

export async function ingestDictionary(db: Db, read: {
  kanjidic2: () => Kanjidic2File;
  jmdict: () => JmdictFile;
  jmnedict: () => JmnedictFile;
}): Promise<void> {
  const known = await ingestKanjidic2(db, read.kanjidic2());
  const lexicon = new LexiconRows();
  const forms = formCharacters(lexicon.rows, known);
  await ingestJmdict(db, lexicon, read.jmdict(), forms.add);
  await forms.recordSource(db);
  await ingestJmnedict(db, lexicon, read.jmnedict());
}

export async function buildJapanesePack(
  url: string, output: string, options: { directory?: string; mirror?: string } = {},
): Promise<PackManifest> {
  const [kanji, words, names] = await Promise.all([
    fetchPinned(pins.kanjidic2, options), fetchPinned(pins.jmdict, options), fetchPinned(pins.jmnedict, options),
  ]);
  return buildPack(url, output, { id: "ja", version: release, license, dependencies: [] }, (db) =>
    ingestDictionary(db, {
      kanjidic2: () => readArchiveJson(kanji, pins.kanjidic2.member) as Kanjidic2File,
      jmdict: () => readArchiveJson(words, pins.jmdict.member) as JmdictFile,
      jmnedict: () => readArchiveJson(names, pins.jmnedict.member) as JmnedictFile,
    }),
  );
}
