# Jargon

Jargon is an open language graph that models your fluency as you learn.

It joins dictionaries, example sentences, word lists and grammar
references into one graph you can explore. Look up a word, see the
sentences that use it, the grammar in those sentences, and the
characters it is written with. The first language pair is Japanese
for English speakers.

Jargon is in early development.

## Quick start

You need Docker, the Node.js version in [`.nvmrc`](.nvmrc) and the pnpm
version in [`package.json`](package.json).

```sh
docker run -d --name jargon-dev -p 127.0.0.1:5432:5432 \
  -e POSTGRES_PASSWORD=jargon -e POSTGRES_DB=jargon pgvector/pgvector:pg17
export DATABASE_URL=postgres://postgres:jargon@127.0.0.1:5432/jargon
pnpm install
pnpm dev
```

Open <http://127.0.0.1:8080>. `pnpm dev` loads a [small sample](fixtures/README.md).
To serve the full dictionary, [run the container](docs/self-hosting.md) with
the released packs.

## Languages

| Language | Data and sources |
| --- | --- |
| Japanese | [`languages/ja`](languages/ja/README.md) |

## Development

```sh
pnpm typecheck
pnpm lint
pnpm test
```

If you use Corepack to manage pnpm, install it with `npm install -g corepack`
and run `corepack enable`.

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

[Data packs](docs/packs.md) explains how data is built, released and loaded.
[AGENTS.md](AGENTS.md) has the conventions for people and coding agents.

## License

Code is licensed under [Apache-2.0](LICENSE). Each data source keeps
its own license.
