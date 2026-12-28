# Run the container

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
