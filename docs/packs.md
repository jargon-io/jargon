# Data packs

Jargon's data ships as packs. Each pack is a directory of tables with a
`manifest.json` that lists its sources, licenses, row counts and content hash.

| Pack | Contents | Build |
| --- | --- | --- |
| `ja` | Japanese words, names and characters | [Japanese](../languages/ja/README.md) |
| `kanjivg` | Kanji strokes and stroke groups | [Japanese](../languages/ja/README.md) |
| `kradfile` | Kanji parts | [Japanese](../languages/ja/README.md) |
| `tatoeba` | Japanese sentences with English translations | [Tatoeba](../corpora/tatoeba/README.md) |
| `speech` (optional) | Japanese sentence recordings by ElevenLabs voices | [Speech](#sentence-recordings) |

[Host Jargon](self-hosting.md) covers loading the released packs.
[The fixture](../fixtures/README.md) is a small sample for development.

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
checks the word, character, sentence and search pages. The release contains one
asset per pack and lists its version, content hash, license, source credits, size,
dependencies and schema. A run with the same pack content leaves the existing
release in place.

The workflow stages reproducible archives with `scripts/stage-pack-release.ts`,
which requires GNU tar.

After a change to the schema version merges, run this workflow on the same
commit. An image loads only packs built for its schema version.

## Sentence recordings

Add `speech` to `JARGON_PACKS` in the Compose `load` service alongside
`tatoeba`, then recreate `load` and `web` as described in
[Host Jargon](self-hosting.md#update). For a local release directory, run

```sh
JARGON_PACKS=ja,kanjivg,kradfile,tatoeba,speech pnpm --filter @jargon/db dataset:load ./packs
```

The pack archive is 2.6 MB. It contains 20,027 recording links and their credits.
Browsers stream MP3s from `https://media.jargon.io`. For a mirror, set
`JARGON_MEDIA_BASE_URL` in the `web` service environment to the mirror's HTTP
or HTTPS base URL. Serve each original as `<key>.mp3` and its slower variants
as `<key>.mp3.rubberband-r3-v1-0.5x.mp3` and `<key>.mp3.rubberband-r3-v1-0.75x.mp3`.

To build the pack, set `DATABASE_URL` and run
`pnpm pack:speech ./packs/speech ./packs/tatoeba` with the built `tatoeba`
pack. The build checks one pinned [recordings manifest][speech-source]
against its SHA-256. Use `JARGON_SOURCE_DIR` to read the asset from disk.

[speech-source]: https://github.com/jargon-io/jargon/releases/tag/speech-kazuha-ryu-v4-speaker-2-peaks-2026-12-10
