# Japanese

The Japanese dictionary packs: words, word parts, names, characters, frequency and JLPT levels.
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
before conversion to Zipf. The loader uses that frequency for word difficulty.
JMdict entries that wordfreq does not count use the model's Zipf estimate.
Entries without either frequency use their JLPT level or the default difficulty.
The [estimates release](https://github.com/jargon-io/jargon/releases/tag/zipf-estimates-2026-12-29)
records the model, prompt version and register for each estimate and includes
its calibration.

## Pinned files

The build verifies the SHA-256 of each pinned file
([dictionary archives](src/dictionary/pins.ts),
[wordfreq](src/dictionary/wordfreq.ts),
[Zipf estimates](src/dictionary/zipf-estimates.ts),
[JLPT lists](src/dictionary/jlpt.ts),
[KanjiVG](src/dictionary/kanjivg.ts) and
[KRADFILE](src/dictionary/kradfile.ts)).
If a download fails or the upstream bytes change, set `JARGON_SOURCE_MIRROR`
to the base URL of an HTTP mirror that serves the original compressed files
at `sha256/<digest>`. For an offline build, set `JARGON_SOURCE_DIR` to a directory
with the twelve files under the filenames in the pins. The same
hash checks apply to mirror and local files.

## Word parts

[`word-parts/parts.jsonl.gz`](word-parts/parts.jsonl.gz) pins the annotated
forms for the JMdict release in [`pins.ts`](src/dictionary/pins.ts). The
build verifies its SHA-256 and resolves each row by dictionary, entry
reference and exact spelling. A spelling without a row has no parts.
The build reads the finished annotations offline and makes zero model calls.

[`word-parts/sources.json`](word-parts/sources.json) credits each tokenizer,
link rule, sense rule and model judgment by task, language and corpus.
The file as a whole ships with the `ja` pack under CC BY-SA 4.0 and uses
JMdict by the Electronic Dictionary Research and Development Group under
the [EDRDG license](https://www.edrdg.org/edrdg/licence.html). The source
records retain the licenses of individual annotations. The compound link
rule, compound review and `食べ物` annotation carry CC0.

To contribute an annotation, decompress the file and add or edit one JSON
line for the exact spelling. The row holds the tokens in order. Each part
names its first token's zero-based position, its length in tokens and
whether it is a primary component. A linked part gives the target
dictionary and entry reference. A selected sense gives the zero-based
sense position in that entry. An unresolved part gives its state and
reason and omits its target. The pinned row for `食べ物` has its own credit.

Name the source of each token, part and sense in the row and register any
new source in `sources.json`. Recompress with `gzip -n -9`, update the
SHA-256 in [`word-parts.ts`](src/dictionary/word-parts.ts), then build and
load the pack to verify the links.
