# AGENTS.md

Jargon is a dictionary and reader for language learners, built from open data.
The first learning path is from English to Japanese.

## Layout

- `apps/web/` holds pages, components and the server. Its only workspace dependency is `@jargon/db`.
- `packages/db/` owns the schema, queries and loader. It is the app's data contract.
- `packages/build/` holds the pack builder, including ingest, provenance and export. Keep language-specific code out.
- `packages/annotate/` holds prompts, output schemas, validators, the runner and gold scoring. Keep language-specific code out.
- `languages/ja/` holds Japanese lexicon sources, grammar points, frequency and level lists, and the gold set.
- `corpora/` holds one directory per corpus pack.

## Commands

Run from the repository root. Use the Node version in `.nvmrc` and the pnpm
version in `package.json`. Run `nvm use` if you use nvm. Enable the pinned pnpm
with `npm install -g corepack` and `corepack enable`, or install that version of
pnpm directly.

- `pnpm install` installs workspace dependencies.
- `pnpm typecheck` runs strict TypeScript checks in every package.
- `pnpm lint` runs ESLint, including the web import boundary.
- `pnpm test` runs the Vitest suites once.
- `actionlint` checks GitHub Actions workflows. CI pins its version and checksum in `.github/workflows/ci.yml`.

## Rules

- A model makes linguistic judgments. Code processes the results. Keep specific words, sentences and readings out of code.
- The build uses pinned files for model outputs. Keep model calls out of the build.
- Use corpus attributes such as register and tier to choose behavior. Keep corpus names out of code.
- Keep the app build independent of the data build. Build each pack independently of other packs.
- Code is Apache-2.0. Each data source keeps its license. Ship share-alike data in a separate pack.
- Keep secrets, private hostnames and personal details out of code, docs, fixtures and commit messages.
- Write commit subjects in the imperative and keep them to 50 characters or fewer. Use the body to explain why.
