# Jargon

A dictionary and reader for language learners, built from open data.

Jargon joins dictionaries, example sentences, word lists and grammar
references into one graph you can explore: look up a word, see the
sentences that use it, the grammar in those sentences, and the
characters it is written with. The first language pair is Japanese
for English speakers.

## Status

Early development. The workspace is ready for contributors.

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

### Fixture dataset

Set `DATABASE_URL` to a local Postgres database with pgvector 0.7 or newer.
The user needs permission to create schemas and install the extension.

`pnpm dev` builds and loads the fixture pack, then serves the word, search
and home pages at `http://localhost:8080`.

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
