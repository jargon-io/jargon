import { lstat, rm } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { buildPack, fetchPinned, readArchiveJson, type Db, type PackManifest } from "@jargon/build";
import { formCharacters } from "./form-characters.ts";
import { ingestJlpt, jlpt } from "./jlpt.ts";
import { ingestJmdict, type JmdictFile } from "./jmdict.ts";
import { ingestJmnedict, type JmnedictFile } from "./jmnedict.ts";
import { ingestJoyo, pinnedJoyo } from "./joyo.ts";
import { ingestKanjidic2, type Kanjidic2File } from "./kanjidic2.ts";
import { ingestKanjivg, kanjivg } from "./kanjivg.ts";
import { ingestKradfile, kradfile, type KradfileFile } from "./kradfile.ts";
import { LexiconRows } from "./lexicon.ts";
import { license, pins, release } from "./pins.ts";
import { ingestWordParts } from "./word-parts.ts";
import { decodeWordfreq, ingestWordfreq, shareWordfreq, wordfreq } from "./wordfreq.ts";
import { ingestZipfEstimates, zipfEstimates } from "./zipf-estimates.ts";

export async function ingestDictionary(db: Db, read: {
  kanjidic2: () => Kanjidic2File;
  jmdict: () => JmdictFile;
  jmnedict: () => JmnedictFile;
}): Promise<Set<number>> {
  const known = await ingestKanjidic2(db, read.kanjidic2());
  const lexicon = new LexiconRows();
  const forms = formCharacters(lexicon.rows, known);
  await ingestJmdict(db, lexicon, read.jmdict(), forms.add);
  await forms.recordSource(db);
  await ingestJmnedict(db, lexicon, read.jmnedict());
  return known;
}

async function requireNewDirectory(path: string): Promise<void> {
  try {
    await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  throw new Error(`${path}: pack output already exists`);
}

export async function buildJapanesePacks(
  url: string, output: string, options: { directory?: string; mirror?: string } = {},
): Promise<PackManifest[]> {
  const strokesOutput = `${output}-${kanjivg.id}`;
  const componentsOutput = `${output}-${kradfile.id}`;
  await Promise.all([output, strokesOutput, componentsOutput].map(requireNewDirectory));
  const joyo = pinnedJoyo();
  const [kanji, words, names, strokes, components, frequencies, levels, estimates] = await Promise.all([
    fetchPinned(pins.kanjidic2, options), fetchPinned(pins.jmdict, options), fetchPinned(pins.jmnedict, options),
    fetchPinned(kanjivg, options), fetchPinned(kradfile, options),
    fetchPinned(wordfreq, options),
    Promise.all(jlpt.files.map(async (file) => ({ level: file.level, csv: (await fetchPinned(file, options)).toString("utf8") }))),
    fetchPinned(zipfEstimates, options),
  ]);
  let known = new Set<number>();
  const ja = await buildPack(url, output, { id: "ja", version: release, license, dependencies: [] }, async (db) => {
    known = await ingestDictionary(db, {
      kanjidic2: () => readArchiveJson(kanji, pins.kanjidic2.member) as Kanjidic2File,
      jmdict: () => readArchiveJson(words, pins.jmdict.member) as JmdictFile,
      jmnedict: () => readArchiveJson(names, pins.jmnedict.member) as JmnedictFile,
    });
    await ingestWordParts(db);
    await ingestJoyo(db, joyo, known);
    const jlptReport = await ingestJlpt(db, levels);
    console.log(
      `${jlpt.id}: ${jlptReport.rows} entries, ${jlptReport.multiLevel} repeats from easier lists, ` +
      `${jlptReport.noEntry} rows without a JMdict ID, ${jlptReport.missing} IDs absent from the dictionary`,
    );
    const spellingReport = await ingestWordfreq(db, decodeWordfreq(frequencies));
    const sharesReport = await shareWordfreq(db);
    console.log(
      `${wordfreq.id}: ${sharesReport.lexemes} entries with frequency, ${spellingReport.multiForm} with multiple counted spellings, ` +
      `${sharesReport.shared} shared spellings across ${sharesReport.sharing} entries`,
    );
    console.log(`Zipf estimates: ${await ingestZipfEstimates(db, estimates)} entries`);
  });
  const dependencies = [{ id: ja.id, contentHash: ja.contentHash }];
  const written = [output];
  try {
    const strokesPack = await buildPack(url, strokesOutput, {
      id: kanjivg.id, version: kanjivg.release, license: kanjivg.license, dependencies,
    }, (db) => ingestKanjivg(db, gunzipSync(strokes).toString("utf8"), known));
    written.push(strokesOutput);
    const componentsPack = await buildPack(url, componentsOutput, {
      id: kradfile.id, version: kradfile.release, license: kradfile.license, dependencies,
    }, (db) => ingestKradfile(db, readArchiveJson(components, kradfile.member) as KradfileFile, known));
    return [ja, strokesPack, componentsPack];
  } catch (error) {
    await Promise.all(written.map((path) => rm(path, { recursive: true, force: true })));
    throw error;
  }
}
