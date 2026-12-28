#!/usr/bin/env bash
set -euo pipefail

image=${1:?usage: scripts/check-pack-release.sh IMAGE RELEASE_DIRECTORY}
packs=$(realpath "${2:?usage: scripts/check-pack-release.sh IMAGE RELEASE_DIRECTORY}/packs")
: "${DATABASE_URL:?Set DATABASE_URL to an empty Postgres database}"

docker run --rm --network host -e DATABASE_URL -e JARGON_PACKS=ja,kanjivg,kradfile,tatoeba \
  --mount "type=bind,source=$packs,target=/packs,readonly" "$image" dataset:load /packs
web=$(docker run -d --network host -e DATABASE_URL -e PORT=18080 "$image")
trap 'status=$?; if ((status)); then docker logs "$web" >&2; fi; docker rm -f "$web" >/dev/null' EXIT

origin=http://127.0.0.1:18080
for ((attempt=0; attempt<60; attempt++)); do
  if curl --fail --silent --max-time 2 "$origin/readyz" >/dev/null; then break; fi
  sleep 1
done
curl --fail --silent --show-error --max-time 2 "$origin/readyz" >/dev/null
for path in '/entry/jmdict/1000320' '/character/%E4%B8%80' '/sentence/tatoeba/1297' '/search?q=%E5%BD%BC%E5%87%A6'; do
  status=$(curl --silent --show-error --max-time 10 --output /dev/null --write-out '%{http_code}' "$origin$path")
  printf '%s %s\n' "$status" "$path"
  [[ $status == 200 ]]
done
