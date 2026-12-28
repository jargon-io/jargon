# Fixture data

`pack.json` pins the pack metadata and the schema version used by the
samples. `tables/` holds PostgreSQL text COPY files in writable column
order. Review these files against the schema when adding or changing
a column in a sampled table.

## Build and load

Run these commands from the repository root. `pnpm dev` builds and loads the
fixture pack, then serves the word, search and home pages at
`http://127.0.0.1:8080`. It uses the `db` service in
[`compose.yaml`](../compose.yaml) unless `DATABASE_URL` is set.

`pnpm fixture` builds and loads the pack without serving it. Set `DATABASE_URL`
to a Postgres database with pgvector 0.7 or newer. The user needs permission to
create schemas and install the extension.

```sh
pnpm fixture
```

The command uses the checked-in samples and prints the published dataset ID.
It prints the pack directory on stderr. Pass a new directory as an argument
to keep the pack at a specific path.
The fixture load preserves existing datasets by default. Set `JARGON_KEEP`
to apply the loader's usual retention policy with that count.

To run the database and HTTP page tests against the loaded fixture, set
`JARGON_TEST_DATABASE_URL` to the same URL and `JARGON_TEST_FIXTURE_ID` to the
printed ID before running `pnpm test`. The test user also needs permission to
create temporary databases for the loader tests.

## Sources and licenses

The fixture collection is licensed under [CC BY-SA 4.0][by-sa].
`tables/source.copy` records the original source versions, licenses and
attributions. `tables/sentence.copy` retains each sentence's source
reference, author where present, and license. `tables/producer.copy`
describes the methods for the derived rows.

| Source | Sampled data | License |
| --- | --- | --- |
| [JMdict][jmdict] by the Electronic Dictionary Research and Development Group | Words, forms, readings, senses, glosses and tags | [CC BY-SA 4.0][edrdg] |
| [JMnedict][jmnedict] by the Electronic Dictionary Research and Development Group | Names, forms, readings, senses, glosses and tags | [CC BY-SA 4.0][edrdg] |
| [KANJIDIC2][kanjidic] by the Electronic Dictionary Research and Development Group | Characters, readings and meanings | [CC BY-SA 4.0][edrdg] |
| [Wikibooks JLPT Guide][wikibooks] contributors | Grammar explanations and example sentences with translations | [CC BY-SA 4.0][wikibooks-license] |
| [Crossmodal-3600][xm3600] by Google LLC | Japanese captions | [CC BY 4.0][by] |
| Jargon caption translations | English translations of the Crossmodal-3600 captions | [CC BY-SA 4.0][by-sa] |
| Jargon grammar catalog | Grammar points grouped by pattern | [CC0 1.0][cc0] |
| Jargon sentence tokens | Segmentation and readings from [Lindera][lindera] with [UniDic-cwj][unidic] | [CC BY-SA 4.0][by-sa] |
| Jargon character links | Matches between characters and written forms | [CC BY-SA 4.0][by-sa] |

The Wikibooks source references identify the revision and example.
Revision histories credit the contributors. [N5][n5], [N4][n4], [N3][n3].

[by]: https://creativecommons.org/licenses/by/4.0/
[by-sa]: https://creativecommons.org/licenses/by-sa/4.0/
[cc0]: https://creativecommons.org/publicdomain/zero/1.0/
[edrdg]: https://www.edrdg.org/edrdg/licence.html
[jmdict]: https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project
[jmnedict]: https://www.edrdg.org/enamdict/enamdict_doc.html
[kanjidic]: https://www.edrdg.org/wiki/index.php/KANJIDIC_Project
[lindera]: https://github.com/lindera/lindera
[n3]: https://en.wikibooks.org/w/index.php?oldid=3651568
[n4]: https://en.wikibooks.org/w/index.php?oldid=4567607
[n5]: https://en.wikibooks.org/w/index.php?oldid=4567610
[unidic]: https://clrd.ninjal.ac.jp/unidic/
[wikibooks]: https://en.wikibooks.org/wiki/JLPT_Guide
[wikibooks-license]: https://en.wikibooks.org/wiki/Wikibooks:Copyrights
[xm3600]: https://google.github.io/crossmodal-3600/
