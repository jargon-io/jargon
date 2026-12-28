# Jargon

A dictionary and reader for language learners, built from open data.

Jargon joins dictionaries, example sentences, word lists and grammar
references into one graph you can explore: look up a word, see the
sentences that use it, the grammar in those sentences, and the
characters it is written with. The first language pair is Japanese
for English speakers.

## Status

Early development. The workspace is ready for contributors.

## Run the container

Use a `linux/amd64` image from `ghcr.io/jargon-io/jargon` tagged
`main-<short-sha>-<commit-unix-timestamp>`. Authenticate to GHCR before pulling
a private image. To build from a checkout, run
`docker build --build-arg JARGON_COMMIT="$(git rev-parse HEAD)" -t jargon .`
and use `jargon` as the image name.

The server needs a Postgres database with pgvector 0.7 or newer. The loader's
database user needs permission to create schemas and install the extension.
Start Postgres, load the [released packs](https://github.com/jargon-io/jargon/releases)
and start the server. This example uses local credentials.

```sh
image='ghcr.io/jargon-io/jargon:main-<short-sha>-<unix-timestamp>'
docker network create jargon
docker run -d --name jargon-db --network jargon \
  -e POSTGRES_PASSWORD=jargon -e POSTGRES_DB=jargon \
  pgvector/pgvector:pg17
# Wait for Postgres to accept connections.
until docker exec jargon-db pg_isready -q -h 127.0.0.1 -U postgres -d jargon; do sleep 1; done
database_url=postgres://postgres:jargon@jargon-db:5432/jargon
docker run --rm --network jargon -e DATABASE_URL="$database_url" \
  -e JARGON_PACKS=ja,kanjivg,kradfile,tatoeba -e GITHUB_TOKEN \
  "$image" dataset:load --release
docker run --rm --network jargon -e DATABASE_URL="$database_url" \
  -p 127.0.0.1:8080:8080 "$image"
```

`JARGON_PACKS` selects a comma-separated list of packs. Include any packs
they depend on. The loader uses the latest pack release by default. Pass a
tag after `--release` to load a specific release. It checks each pack against
its content hash and rejects a schema mismatch before loading. Run
`docker run --rm "$image" dataset:load --schema-version` to print the schema
version the image reads. Run the same load command after an unclean Postgres
restart.

Use `/livez` for liveness and `/readyz` or `/healthz` for readiness. `/healthz`
reports `commit` and `schemaVersion` as JSON. It returns `200` after the
dictionary warms up and `503` when it cannot serve a dataset.
If dictionary startup fails, the server logs the error and retries every
5 seconds.

## Development

Use the Node.js version in [`.nvmrc`](.nvmrc) and the pnpm version pinned in
[`package.json`](package.json). Run `nvm use` if you use nvm. If you use
Corepack to manage pnpm, install it with `npm install -g corepack` and run
`corepack enable`.

Run these commands from the repository root.

```sh
pnpm install
pnpm typecheck
pnpm lint
pnpm test
```

Run `actionlint` when you change a GitHub Actions workflow. CI pins its version
and checksum in [`.github/workflows/ci.yml`](.github/workflows/ci.yml).
Follow the [actionlint installation guide](https://github.com/rhysd/actionlint/blob/main/docs/install.md) to install it locally.

### Release packs

Run [Release packs](.github/workflows/pack-release.yml) from the Actions tab.
It builds the four packs, loads the release assets into an empty database and
checks the word, character, sentence and search pages. The release contains one
asset per pack and lists its version, content hash, license, source credits, size,
dependencies and schema. A run with the same pack content leaves the existing
release in place.

The workflow stages reproducible archives with `scripts/stage-pack-release.ts`,
which requires GNU tar.

### Japanese dictionary pack

Set `DATABASE_URL` to a local Postgres database with pgvector 0.7 or newer.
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

- `ja` includes JMdict, JMnedict, KANJIDIC2 and the 2010
  [jōyō kanji table](languages/ja/joyo/2010-11-30.txt). The build checks the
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

Each spelling's wordfreq count is shared among the JMdict entries that count it.
An entry marked common in JMdict or listed in JLPT gets weight 10. Every
other entry gets weight 1. An entry's frequency sums its spelling shares
before conversion to Zipf. The loader uses that frequency or the JLPT
level for word difficulty. An entry without either gets the default difficulty.

An offline build on a 4-vCPU, 8 GiB VM with PostgreSQL 17 took 3 min 41 s.
Peak build-process RSS was 2.05 GiB.

The build verifies the SHA-256 of each pinned file
([dictionary archives](languages/ja/src/dictionary/pins.ts),
[wordfreq](languages/ja/src/dictionary/wordfreq.ts),
[JLPT lists](languages/ja/src/dictionary/jlpt.ts),
[KanjiVG](languages/ja/src/dictionary/kanjivg.ts) and
[KRADFILE](languages/ja/src/dictionary/kradfile.ts)).
If a download fails or the upstream bytes change, set `JARGON_SOURCE_MIRROR`
to the base URL of an HTTP mirror that serves the original compressed files
at `sha256/<digest>`. For an offline build, set `JARGON_SOURCE_DIR` to a directory
with the eleven files under the filenames in the pins. The same
hash checks apply to mirror and local files.

### Tatoeba sentence pack

Build the Japanese sentences and their direct English translations with the same
`DATABASE_URL` as the dictionary pack. The build downloads the [pinned snapshot](corpora/tatoeba/src/pin.ts)
from GitHub Releases and verifies its SHA-256. Set `JARGON_SOURCE_DIR` to a directory
containing the original gzip under its pinned filename, or set
`JARGON_SOURCE_MIRROR` to an HTTP mirror that serves it at `sha256/<digest>`.
Both overrides use the pin's SHA-256.

```sh
pnpm pack:tatoeba ./pack-tatoeba
pnpm --filter @jargon/db dataset:load ./pack-ja ./pack-ja-kanjivg ./pack-ja-kradfile ./pack-tatoeba
pnpm --filter @jargon/web dev
```

The build keeps `CC-BY-2.0-FR` and `CC0-1.0` sentences, including those with no
contributor on record. CC BY 2.0 requires the author's name when one is supplied.
If the contributor is absent, the page credits Tatoeba with a link to the
sentence and shows the license. The build skips sentences with a missing or
unrecognized license. It removes links to skipped sentences and includes an
English sentence only when it translates an included Japanese sentence. A
Japanese sentence can have zero English translations.

#### Refresh the snapshot

Install `bzip2` and run this command from the repository root.

```sh
pnpm snapshot:tatoeba ./snapshots
```

The command downloads the current [Tatoeba exports](https://tatoeba.org/en/downloads).
It uses the date of the Japanese detailed export's `Last-Modified` header and
requires the other four files to be dated that day or the next day. If Tatoeba
is replacing the exports, run the command after the files agree. The snapshot
records the five export file digests, credits Tatoeba, and preserves sentence
IDs, text, direct links, licenses and contributor credits. The same exports
produce the same JSONL. To replay archived exports, set `TATOEBA_EXPORTS` to an
HTTP server that serves the same `jpn/` and `eng/` paths with the original
`Last-Modified` dates. The pack uses the exported sentences and translations
without tokenization.

The command prints the snapshot's path and SHA-256. Publish that gzip as a
GitHub release asset under `tatoeba-<yyyy-mm-dd>`. Credit Tatoeba and its
contributors in the release notes, and include the export date and licenses.
In [`pin.ts`](corpora/tatoeba/src/pin.ts), set `release` to that date, set
`pin.sha256` to the printed digest and update the five input hashes from the
first JSONL record. Run `pnpm pack:tatoeba` into a new directory to verify the pin.

The snapshot tests also use `bzip2`. The [test excerpt](corpora/tatoeba/samples/exports) comes from the December 26,
2026 Tatoeba export. Its sentences retain their Tatoeba contributor credits and
their [CC BY 2.0 France](https://creativecommons.org/licenses/by/2.0/fr/) or
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) licenses.

### Load multiple packs

Pass the pack directories to `dataset:load`, or set `JARGON_PACKS` to a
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

### Fixture dataset

Set `DATABASE_URL` to a local Postgres database with pgvector 0.7 or newer.
The user needs permission to create schemas and install the extension.

`pnpm dev` builds and loads the fixture pack, then serves the word, search
and home pages at `http://127.0.0.1:8080`.

```sh
pnpm fixture
```

The command uses the checked-in samples and prints the published dataset ID.
It prints the pack directory on stderr. Pass a new directory as an argument
to keep the pack at a specific path. See [the fixture sources](fixtures/).
The fixture load preserves existing datasets by default. Set `JARGON_KEEP`
to apply the loader's usual retention policy with that count.

To run the database and HTTP page tests against the loaded fixture, set
`JARGON_TEST_DATABASE_URL` to the same URL and `JARGON_TEST_FIXTURE_ID` to the
printed ID before running `pnpm test`. The test user also needs permission to
create temporary databases for the loader tests.

## Layout

| Directory | Role |
| --- | --- |
| [`apps/web/`](apps/web/) | Pages, components and server. Its only workspace import is `@jargon/db`. |
| [`packages/db/`](packages/db/) | Schema, queries and loader. Defines the app's data contract. |
| [`packages/build/`](packages/build/) | Language-independent pack builder for ingest, provenance and export. |
| [`packages/annotate/`](packages/annotate/) | Language-independent annotation prompts, schemas, validators, runner and gold scoring. |
| [`languages/ja/`](languages/ja/) | Japanese lexicon sources, grammar points, frequency and level lists, and the gold set. |
| [`corpora/`](corpora/) | One directory per corpus pack. |

## License

Code is licensed under [Apache-2.0](LICENSE). Each data source keeps
its own license.
