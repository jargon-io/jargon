#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

image=${1:?usage: scripts/check-image.sh IMAGE COMMIT}
commit=${2:?usage: scripts/check-image.sh IMAGE COMMIT}
work=$(mktemp -d)
network=jargon-image-${work##*.}
postgres=$network-postgres
web=$network-web

cleanup() {
  if [[ $1 != 0 ]]; then
    docker logs "$web" >&2 || true
    docker logs "$postgres" >&2 || true
  fi
  docker rm -f "$web" "$postgres" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap 'cleanup "$?"' EXIT

wait_for_http() {
  local path=$1 expected=$2 status attempt
  for ((attempt=0; attempt<60; attempt++)); do
    status=$(curl --silent --max-time 2 -o "$work/response" -w '%{http_code}' "$origin$path") || true
    [[ $status != "$expected" ]] || return 0
    sleep 1
  done
  echo "$path returned $status, expected $expected" >&2
  return 1
}

start_web() {
  docker run -d --name "$web" --network "$network" -p 127.0.0.1::8080 \
    -e DATABASE_URL="$database_url" "$image" >/dev/null
  origin=http://$(docker port "$web" 8080/tcp)
}

check_health() {
  wait_for_http /healthz "$1"
  jq -ce --arg commit "$commit" --arg schema "$schema" \
    'select(.commit == $commit and .schemaVersion == $schema)' "$work/response"
  echo "$1 /healthz"
}

docker network create "$network" >/dev/null
docker run -d --name "$postgres" --network "$network" -p 127.0.0.1::5432 \
  -e POSTGRES_PASSWORD=jargon -e POSTGRES_DB=jargon \
  pgvector/pgvector:pg17@sha256:5b07d56d9dff59b4dcfa6bb385f1870c9c4a2f30389bab4444e8d361e0739061 >/dev/null
for ((attempt=0; attempt<60; attempt++)); do
  if docker exec "$postgres" pg_isready -q -h 127.0.0.1 -U postgres -d jargon; then break; fi
  sleep 1
done
docker exec "$postgres" pg_isready -h 127.0.0.1 -U postgres -d jargon
database_url=postgres://postgres:jargon@${postgres}:5432/jargon
schema=$(docker run --rm "$image" dataset:load --schema-version)

start_web
check_health 503

docker exec "$postgres" createdb -U postgres jargon_fixture
DATABASE_URL="postgres://postgres:jargon@$(docker port "$postgres" 5432/tcp)/jargon_fixture" \
  node --input-type=module -e '
    import { buildFixture } from "./packages/build/src/fixture.ts";
    await buildFixture(process.env.DATABASE_URL, "fixtures", process.argv[1]);
  ' "$work/pack"
docker run --rm --network "$network" -e DATABASE_URL="$database_url" \
  --mount "type=bind,source=$work/pack,target=/pack,readonly" "$image" dataset:load /pack

wait_for_http /readyz 200
docker rm -f "$web" >/dev/null
start_web
wait_for_http /readyz 200
check_health 200
while IFS= read -r path || [[ -n $path ]]; do
  status=$(curl --silent --show-error --max-time 10 -o "$work/response" -w '%{http_code}' "$origin$path")
  echo "$status $path"
  [[ $status == 200 ]]
  grep -qi '^<!doctype html>' "$work/response"
done < scripts/image-smoke-paths.txt
