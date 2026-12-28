# Jargon

Jargon is an open language graph that models your fluency as you learn.

It joins dictionaries, example sentences, word lists and grammar
references into one graph you can explore. Look up a word, see the
sentences that use it, the grammar in those sentences, and the
characters it is written with. The first language pair is Japanese
for English speakers.

## Run it

```sh
curl -O https://raw.githubusercontent.com/jargon-io/jargon/main/compose.yaml
docker compose up -d
```

Open <http://127.0.0.1:8080>. The first start downloads and loads the data.
[Host Jargon](docs/self-hosting.md) covers updates and configuration.

## Languages

| Language | Data and sources |
| --- | --- |
| Japanese | [`languages/ja`](languages/ja/README.md) |

## Development

You need Docker, the Node.js version in [`.nvmrc`](.nvmrc) and the pnpm version
in [`package.json`](package.json). `corepack enable` sets up pnpm. If Corepack
is missing, run `npm install -g corepack` first.

```sh
docker compose up -d --wait db
pnpm install
pnpm dev
```

`pnpm dev` serves a [small sample](fixtures/README.md) at <http://127.0.0.1:8080>.
Set `PORT` to use another port, or `DATABASE_URL` to use another Postgres.

```sh
pnpm typecheck
pnpm lint
pnpm test
```

Run `actionlint` when you change a GitHub Actions workflow. CI pins its version
and checksum in [`.github/workflows/ci.yml`](.github/workflows/ci.yml).
See the [installation guide](https://github.com/rhysd/actionlint/blob/main/docs/install.md).

| Directory | Role |
| --- | --- |
| [`apps/web`](apps/web/) | Pages, components and server |
| [`packages/db`](packages/db/) | Schema, queries and loader |
| [`packages/build`](packages/build/) | Pack builder |
| [`packages/annotate`](packages/annotate/) | Sentence annotation and scoring |
| [`languages`](languages/) | One directory per language |
| [`corpora`](corpora/) | One directory per sentence corpus, such as [Tatoeba](corpora/tatoeba/README.md) |

To contribute sentence recordings, follow the [speech batch guide](docs/speech-batch.md).

[Data packs](docs/packs.md) explains how data is built, released and loaded.
[AGENTS.md](AGENTS.md) has the conventions for people and coding agents.

Anyone can annotate Japanese sentences with a coding agent, an API or a local
model. See [Contribute sentence annotations](languages/ja/ANNOTATION.md#contribute-sentence-annotations).

## License

Code is licensed under [Apache-2.0](LICENSE). Each data source keeps
its own license.
