# Data packs

Jargon's data ships as packs. Each pack is a directory of tables with a
`manifest.json` that lists its sources, licenses, row counts and content hash.

| Pack | Contents | Build |
| --- | --- | --- |
| `ja` | Japanese words, names and characters | [Japanese](../languages/ja/README.md) |
| `kanjivg` | Kanji strokes and stroke groups | [Japanese](../languages/ja/README.md) |
| `kradfile` | Kanji parts | [Japanese](../languages/ja/README.md) |
| `tatoeba` | Japanese sentences with English translations | [Tatoeba](../corpora/tatoeba/README.md) |
| `tatoeba-annotations` | Word examples and sentence readings from 4,496 annotated Tatoeba sentences | [Tatoeba annotations](#tatoeba-annotations) |
| `tatoeba-explicit` (optional) | Marked sexually explicit sentences and their translations | [Explicit sentences](#explicit-sentences) |
| `speech` (optional) | Japanese sentence recordings by ElevenLabs voices | [Speech](#sentence-recordings) |
| `embeddings` (optional) | Vectors for word senses and visible Japanese sentences | [Search by meaning](#search-by-meaning) |

[Host Jargon](self-hosting.md) covers loading the released packs.
[The fixture](../fixtures/README.md) is a small sample for development.

## Declare sources

Every row names the source it came from. `insertSource` writes a source, and
each states what it covers:

| Field | Value |
| --- | --- |
| `language` | The studied language its rows describe, as a BCP 47 tag, or `null` for several. |
| `corpus` | The ID of the source that holds its corpus, or `null` for none. A corpus names itself. |

A source made by a rule or a model also states its `task`, an ID such as
`word-senses`. The same task has the same ID in every language, whatever does it.
A new model, prompt or harness for a task is a new source. Rows it redoes name
the new source, and the rest keep the old one.

- `readerLanguage` is the language of the text it writes for a reader.
- `provider` is the service that served the model. `harness` is the program that ran it.
- `examples` holds real exchanges with the model. Never write one by hand.

## Load built packs

Run these commands from the repository root. Pass the pack directories to `dataset:load`, or set `JARGON_PACKS` to a
comma-separated list of names and pass their parent directory. Each name
selects a subdirectory. With no parent argument, the command uses the
directory where it was invoked.

```sh
JARGON_PACKS=ja,my-corpus pnpm --filter @jargon/db dataset:load ./packs
```

In the container, mount a built pack directory and run `dataset:load /pack`.
For a directory of bare COPY files, pass the schema version as a second argument.

Each manifest lists its dependencies as `{"id": "ja", "contentHash": "<sha256>"}`
objects. Include every required pack. Each source has one owning pack.
Integer row IDs belong to each pack. They resolve to a matching local row
first, then to a unique match among the pack's direct dependencies. A pack
can reference dependency rows whose IDs it does not use locally. The loader
rejects missing references and references that match multiple dependencies.
This also applies to numeric row IDs in provenance keys. Natural keys, such
as source IDs and character codepoints, are shared across packs. A pack can
reference a source declared by a dependency. The loader walks pack IDs in
sorted order and visits dependencies first, so argument order gives the same
dataset. Loading a single pack keeps its row IDs. The loader computes search
text, ratings and node lists after merging the packs.

## Release packs

Run [Release packs](../.github/workflows/pack-release.yml) from the Actions tab.
It builds the packs, loads the release assets into an empty database and
checks the word, character, sentence and search pages. The check verifies
that a word page shows Tatoeba examples and a sentence page links to an
annotated word. The release contains one asset per pack and lists its version,
content hash, license, source credits, size,
dependencies and schema. A run with the same pack content leaves the existing
release in place.

The workflow stages reproducible archives with `scripts/stage-pack-release.ts`,
which requires GNU tar.

After a change to the schema version merges, run this workflow on the same
commit. An image loads only packs built for its schema version.

## Tatoeba annotations

The default Compose setup loads `tatoeba-annotations` with the exact `ja`
and `tatoeba` packs listed in its manifest. The [annotation input release](https://github.com/jargon-io/jargon/releases/tag/tatoeba-annotations-2026-12-29)
contains the model records, the sampler input, the original pack manifests and their SHA-256s. See
[Build a Tatoeba annotation pack](../languages/ja/ANNOTATION.md#build-a-tatoeba-annotation-pack).

Release packs builds `ja`, `kanjivg` and `kradfile` from the branch's source.
When a dependency's content hash changes, the annotation builder compares
these tables' file hashes with the original manifests:

- `ja` uses `lexeme`, `sense`, `gloss`, `reading` and `written_form`.
- `tatoeba` uses `sentence`, `sentence_hidden` and `translation`.

New records are needed only when one of these tables changes. In that case,
publish matching records, sampler input and manifests and update the
[annotation pin](../languages/ja/src/annotation-pin.ts) before running Release packs.

## Explicit sentences

`tatoeba-explicit` depends on the exact base `tatoeba` pack. It adds
sexually explicit sentences and translations kept out of the base pack.
The default Compose setup leaves it out. To opt in, add `tatoeba-explicit`
to `JARGON_PACKS` and [reload the dataset](self-hosting.md#update).

The 3 recordings and 13 vectors for marked sentences are omitted from released packs.

## Sentence recordings

Add `speech` to `JARGON_PACKS` in the Compose `load` service alongside
`tatoeba`, then recreate `load` and `web` as described in
[Host Jargon](self-hosting.md#update). For a local release directory, run

```sh
JARGON_PACKS=ja,kanjivg,kradfile,tatoeba,tatoeba-annotations,speech pnpm --filter @jargon/db dataset:load ./packs
```

The pack archive is 2.6 MB. It contains 20,024 recording links and their credits.
Browsers stream MP3s from `https://media.jargon.io`. For a mirror, set
`JARGON_MEDIA_BASE_URL` in the `web` service environment to the mirror's HTTP
or HTTPS base URL. Serve each original as `<key>.mp3` and its slower variants
as `<key>.mp3.rubberband-r3-v1-0.5x.mp3` and `<key>.mp3.rubberband-r3-v1-0.75x.mp3`.

To build the pack, set `DATABASE_URL` and run
`pnpm pack:speech ./packs/speech ./packs/tatoeba` with the built `tatoeba`
pack. The build checks one pinned [recordings manifest][speech-source]
against its SHA-256. Use `JARGON_SOURCE_DIR` to read the asset from disk.

[speech-source]: https://github.com/jargon-io/jargon/releases/tag/speech-kazuha-ryu-v4-speaker-2-peaks-2026-12-10

## Search by meaning

`embeddings` depends on the exact `ja` and `tatoeba` packs named in its
manifest. Add it to `JARGON_PACKS` when loading a release or a local pack directory.
Set `OPENROUTER_API_KEY` on the web service to embed queries.

```sh
JARGON_PACKS=ja,kanjivg,kradfile,tatoeba,tatoeba-annotations,embeddings pnpm --filter @jargon/db dataset:load --release
```

The pack is a 241 MiB download. It indexes 254,738 word senses and 247,485
visible Japanese sentences.

The benchmark loaded each configuration once into a fresh PostgreSQL 17.12
database on a VM with 4 vCPUs (AMD Ryzen 7 4800U) and 8 GiB RAM. Timing starts
after the pack archives are downloaded and unpacked. Database size is
`pg_database_size` after the load.

| Packs | Load time | Database size |
| --- | ---: | ---: |
| `ja`, `kanjivg`, `kradfile`, `tatoeba` | 5 min 42 s | 1.63 GiB |
| Same packs plus `embeddings` | 39 min 44 s | 3.45 GiB |

Allow extra disk space for downloaded and unpacked packs, PostgreSQL WAL,
temporary files, and any datasets retained from earlier loads.

Both vector indexes built with 1 GiB of index-build memory, no parallel
workers, and Compose's default 1 GiB of database shared memory. The
[release workflow](../.github/workflows/pack-release.yml) uses two parallel
workers and 2 GiB of database shared memory.

The build selects Japanese sentences with no `sentence_hidden` entry.
For the December 5, 2026 Tatoeba snapshot, a pinned list supplies the 1,523
hidden sentence references because the snapshot lacks visibility metadata.

The vectors were made with `google/gemini-embedding-2` from December 5 through
December 17, 2026 and are available under [CC BY-SA 4.0][embeddings-license].
To reproduce the released pack, download the [vectors file][embeddings-vectors],
set `DATABASE_URL` and run this command with the matching `ja` and `tatoeba`
packs. `--distribution` records the public download URL in the pack.

```sh
pnpm pack:embeddings ./packs/embeddings ./packs/ja ./packs/tatoeba ./embeddings-2026-12-17.bin.gz \
  --distribution https://github.com/jargon-io/jargon/releases/download/embeddings-2026-12-17/embeddings-2026-12-17.bin.gz
```

The build joins the hashes of exact texts to the vectors file without calling
the model. Partial coverage is supported. To count distinct eligible texts
without vectors and estimate their cost, run the following command.

```sh
pnpm embed:missing ./packs/ja ./packs/tatoeba ./embeddings-2026-12-17.bin.gz
```

The estimate uses input bytes as a proxy for tokens and prints the price and
the conservative allowance used for the budget check. To embed those texts,
set `OPENROUTER_API_KEY` and append a new output filename and `--budget USD`
with an approved dollar amount. If a request fails after earlier batches
succeed, use the saved output file as input to continue.
The output covers eligible texts from the supplied packs. Use the full
`ja` and `tatoeba` packs when preparing a release file.

[embeddings-license]: https://creativecommons.org/licenses/by-sa/4.0/
[embeddings-vectors]: https://github.com/jargon-io/jargon/releases/tag/embeddings-2026-12-17
