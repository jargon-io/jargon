# Host Jargon

You need Docker with Compose. The image is built for `linux/amd64`. Docker
Desktop emulates it on Apple silicon.

```sh
curl -O https://raw.githubusercontent.com/jargon-io/jargon/main/compose.yaml
docker compose up -d
```

Open <http://127.0.0.1:8080>. The first start downloads the
[released packs](https://github.com/jargon-io/jargon/releases) and loads them
into Postgres before the site comes up. The default packs include
`tatoeba-annotations`, which adds examples to word pages and readings and
word links to annotated sentence pages. `docker compose logs -f load`
shows the load progress.

## Update

```sh
docker compose pull
docker compose up -d --force-recreate load web
```

This loads the newest packs and starts the site on the newest image. The site
is down while the packs load.

## Restart

`docker compose stop` and `docker compose start db web` keep the loaded data.
After a crash or power loss, run
`docker compose up -d --force-recreate load web` to load it again.

## Change the setup

- Packs: edit `JARGON_PACKS` in `compose.yaml`. Include any packs they depend
  on. To load a specific release, add its tag after `--release`. The loader
  checks each pack against its content hash and rejects a schema mismatch.
- Explicit sentences are opt-in. Append `tatoeba-explicit` to the Compose
  pack list and [reload the dataset](#update) to include them.
- Your own Postgres: set `DATABASE_URL` on `load` and `web`, then remove the
  `db` service and `load`'s `depends_on`. Your Postgres needs pgvector
  0.7 or newer and a user who can create schemas and install the extension.
- Search by meaning: add `embeddings` to `JARGON_PACKS` on `load`, keeping
  `ja` and `tatoeba`. With the default packs, the value is
  `ja,kanjivg,kradfile,tatoeba,tatoeba-annotations,embeddings`. Set `OPENROUTER_API_KEY` on `web`,
  then [reload the dataset](#update). The default Compose setup serves text search.
  The pack adds a 241 MiB download. On a VM with 4 vCPUs (AMD Ryzen 7 4800U)
  and 8 GiB RAM, a fresh load of `ja`, `kanjivg`, `kradfile` and `tatoeba`
  took 5 min 42 s and left a 1.63 GiB database. A fresh load of those four packs
  plus `embeddings` took 39 min 44 s and left a 3.45 GiB database.
  Timing starts after the pack archives are downloaded and unpacked.
  Allow extra disk space for downloaded and unpacked
  packs, PostgreSQL WAL, temporary files, and any datasets retained from earlier
  loads.
  Both vector indexes built with the defaults of 1 GiB of database shared
  memory, 1 GiB of index-build memory, and no parallel workers. To use two
  parallel workers as in the release workflow, set `JARGON_INDEX_WORKERS: "2"`
  on `load` and raise `db`'s `shm_size` to `2g`.
  Each new query sent to OpenRouter is a paid call.
  [Pack details](packs.md#search-by-meaning)
- Image version: each build is also tagged
  `main-<short-sha>-<commit-unix-timestamp>`.
  `docker run --rm <image> dataset:load --schema-version` prints the schema
  version an image reads.
- Your own build: run
  `docker build --platform linux/amd64 --build-arg JARGON_COMMIT="$(git rev-parse HEAD)" -t jargon .`
  in a checkout, then set `image: jargon` on `load` and `web`.
- Health checks: `/livez` for liveness and `/readyz` or `/healthz` for
  readiness. `/healthz` reports `commit` and `schemaVersion` as JSON. It
  returns `200` after the dictionary warms up and `503` when it cannot serve a
  dataset. If dictionary startup fails, the server logs the error and retries
  every 5 seconds.
- Page requests: `web` writes one JSON line to standard output per request,
  including requests turned away with `503`. Each `page_request` line records
  the start time, method, path, status, total duration, time waiting for a page
  slot (`waitMs`) and user agent. Both times are in milliseconds. A client that
  disconnects while waiting is logged with status `499`.
  It omits query strings, IP addresses and cookies. Health checks, `robots.txt`
  and static assets are skipped. Set `JARGON_REQUEST_LOG: "0"` in the `web`
  service's environment to turn off page request logging.
