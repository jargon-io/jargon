# Host Jargon

You need Docker with Compose.

```sh
curl -O https://raw.githubusercontent.com/jargon-io/jargon/main/compose.yaml
docker compose up -d
```

Open <http://127.0.0.1:8080>. The first start downloads the
[released packs](https://github.com/jargon-io/jargon/releases) and loads them
into Postgres before the site comes up. `docker compose logs -f load` shows
its progress.

## Update

```sh
docker compose pull
docker compose up -d
```

This loads the newest packs and restarts the site on the newest image.
Run `docker compose up -d` after Postgres crashes or loses power too. It
restores the data.

## Change the setup

- Packs: edit `JARGON_PACKS` in `compose.yaml`. Include any packs they depend
  on. To load a specific release, add its tag after `--release`. The loader
  checks each pack against its content hash and rejects a schema mismatch.
- Your own Postgres: set `DATABASE_URL` on `load` and `web`. It needs pgvector
  0.7 or newer and a user who can create schemas and install the extension.
- Image version: each build is also tagged
  `main-<short-sha>-<commit-unix-timestamp>`.
  `docker run --rm <image> dataset:load --schema-version` prints the schema
  version an image reads.
- Health checks: `/livez` for liveness and `/readyz` or `/healthz` for
  readiness. `/healthz` reports `commit` and `schemaVersion` as JSON. It
  returns `200` after the dictionary warms up and `503` when it cannot serve a
  dataset. If dictionary startup fails, the server logs the error and retries
  every 5 seconds.
