# Japanese

The Japanese dictionary packs: words, names, characters, frequency and JLPT levels.
[ANNOTATION.md](ANNOTATION.md) covers sentence annotation.

## Build and load

Run these commands from the repository root. Set `DATABASE_URL` to a local Postgres database with pgvector 0.7 or newer.
The user needs permission to create schemas and install the extension. Build
into a new directory, then load the pack and start the web app.

```sh
pnpm pack:ja ./pack-ja
pnpm --filter @jargon/db dataset:load ./pack-ja ./pack-ja-kanjivg ./pack-ja-kradfile
pnpm --filter @jargon/web dev
```

The build writes the dictionary pack and two sibling directories with suffixes
`-kanjivg` and `-kradfile`. It prints one content hash per pack. Each
`manifest.json` lists its source versions, licenses, attributions and row counts.

An offline build on a 4-vCPU, 8 GiB VM with PostgreSQL 17 took 3 min 41 s.
Peak build-process RSS was 2.05 GiB.

## Sources

- `ja` includes JMdict, JMnedict, KANJIDIC2 and the 2010
  [jōyō kanji table](joyo/2010-11-30.txt). The build checks the
  SHA-256 of the checked-in main-table transcription. Its source row records
  the SHA-256 of the Agency for Cultural Affairs' PDF. Membership follows the
  main table's codepoints, including `𠮟`, `塡`, `剝` and `頰`.
- [wordfreq](https://github.com/rspeer/wordfreq) supplies Japanese spelling
  frequencies from release `3.2` under CC BY-SA 4.0.
- Jonathan Waller's unofficial JLPT vocabulary lists use
  [yomitan-jlpt-vocab](https://github.com/stephenmk/yomitan-jlpt-vocab)'s
  JMdict mappings under CC BY-SA 4.0. Each entry keeps its easiest level.
  The build counts list rows without a JMdict ID and IDs missing from the
  packed dictionary.
- `kanjivg` includes KanjiVG strokes and stroke groups under CC BY-SA 3.0.
- `kradfile` includes the parts of JIS X 0208 kanji under CC BY-SA 4.0.
  The components from `kradfile2` carry a different license and are excluded.

Load `ja` (CC BY-SA 4.0) for word, name, character and search pages.
Both character source packs declare the exact `ja` content hash they use.

## Frequency and difficulty

Each spelling's wordfreq count is shared among the JMdict entries that count it.
An entry marked common in JMdict or listed in JLPT gets weight 10. Every
other entry gets weight 1. An entry's frequency sums its spelling shares
before conversion to Zipf. The loader uses that frequency or the JLPT
level for word difficulty. An entry without either gets the default difficulty.

## Pinned files

The build verifies the SHA-256 of each pinned file
([dictionary archives](src/dictionary/pins.ts),
[wordfreq](src/dictionary/wordfreq.ts),
[JLPT lists](src/dictionary/jlpt.ts),
[KanjiVG](src/dictionary/kanjivg.ts) and
[KRADFILE](src/dictionary/kradfile.ts)).
If a download fails or the upstream bytes change, set `JARGON_SOURCE_MIRROR`
to the base URL of an HTTP mirror that serves the original compressed files
at `sha256/<digest>`. For an offline build, set `JARGON_SOURCE_DIR` to a directory
with the eleven files under the filenames in the pins. The same
hash checks apply to mirror and local files.
