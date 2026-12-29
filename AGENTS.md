# AGENTS.md

Jargon is an open language graph that models your fluency as you learn.
The first learning path is from English to Japanese.

## Layout

- `apps/web/` holds pages, components and the server. Its only workspace dependency is `@jargon/db`.
- `packages/db/` owns the schema, queries and loader. It is the app's data contract.
- `packages/build/` holds the pack builder, including ingest, provenance and export. Keep language-specific code out.
- `packages/annotate/` holds prompts, output schemas, validators, the runner and gold scoring. Keep language-specific code out.
- `languages/ja/` holds Japanese lexicon sources, grammar points, frequency and level lists, and the gold set.
- `corpora/` holds one directory per corpus pack.

Use the [language quality runbook](docs/language-quality.md) to find, count and fix annotation faults.

## Commands

Run from the repository root. Use the Node version in `.nvmrc` and the pnpm
version in `package.json`. Run `nvm use` if you use nvm. Enable the pinned pnpm
with `npm install -g corepack` and `corepack enable`, or install that version of
pnpm directly.

- `pnpm install` installs workspace dependencies.
- `pnpm typecheck` runs strict TypeScript checks in every package.
- `pnpm lint` runs ESLint, including the web import boundary.
- `pnpm test` runs the Vitest suites once.
- `actionlint` checks GitHub Actions workflows. See the Development section in `README.md` for installation.

## Rules

- A model makes linguistic judgments. Code processes the results. Keep specific words, sentences and readings out of code.
- The build uses pinned files for model outputs. Keep model calls out of the build.
- Use corpus attributes such as register and tier to choose behavior. Keep corpus names out of code.
- Keep the app build independent of the data build. Build each pack independently of other packs.
- A page shows the data and its links. Don't add introductions or text that explains the page.
- Mark an active link with a color, a background or a border. A change of weight or size moves the text around it.
- Code is Apache-2.0. Each data source keeps its license. Ship share-alike data in a separate pack.
- Keep secrets, private hostnames and personal details out of code, docs, fixtures and commit messages.
- Write commit subjects in the imperative and keep them to 50 characters or fewer. Use the body to explain why.

## Database

Run the database tests with `JARGON_TEST_DATABASE_URL` set to a Postgres
connection URL. The test user needs permission to create a temporary database
and install `vector` there. CI starts Postgres with pgvector.

Set `DATABASE_URL` and run `pnpm fixture` to build and load the pinned sample
in `fixtures/`. To load one dataset from built packs, run
`pnpm --filter @jargon/db dataset:load <directory> [<directory> ...]`.
With `JARGON_PACKS` set, pass the parent directory of the named packs.
The loader reads the schema version from `manifest.json`. Pass the version
as a second argument when loading a single directory of bare COPY files.
`pnpm --filter @jargon/db dataset:load --schema-version` prints the current
schema version. Each `<table>.copy.zst` file contains Postgres binary COPY
with writable columns in schema order. Omitted tables start empty.

The loader keeps the newest two datasets of its schema version by default.
`JARGON_KEEP` sets that count. A repeated load preserves the dataset it returns
and leaves its registry timestamp unchanged. Reload from the dataset files
after an unclean Postgres restart. The registry and dataset tables are unlogged.

## Web

`pnpm dev` loads the fixture pack and serves it on port 8080. It uses the `db`
service in `compose.yaml` unless `DATABASE_URL` is set. Start that service with
`docker compose up -d --wait db`. `pnpm --filter @jargon/web dev` needs
`DATABASE_URL` and opens an already loaded dataset. Both accept `PORT` to change the port.
`pnpm build` builds the app. `pnpm --filter @jargon/web start` serves that
build from a loaded dataset. Set `JARGON_DATASET_ID` in either package-level
command to choose a dataset by ID. `/livez` answers as soon as the server
starts, and `/readyz` answers `200` after the dictionary warms up.
`pnpm --filter @jargon/web storybook` serves the component stories.
