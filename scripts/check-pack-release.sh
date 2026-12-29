#!/usr/bin/env bash
set -euo pipefail

image=${1:?usage: scripts/check-pack-release.sh IMAGE RELEASE_DIRECTORY}
packs=$(realpath "${2:?usage: scripts/check-pack-release.sh IMAGE RELEASE_DIRECTORY}/packs")
pack_names=${JARGON_PACKS:-ja,kanjivg,kradfile,tatoeba,tatoeba-annotations}
: "${DATABASE_URL:?Set DATABASE_URL to an empty Postgres database}"

docker run --rm --network host -e DATABASE_URL -e "JARGON_PACKS=$pack_names" \
  -e JARGON_INDEX_MEMORY -e JARGON_INDEX_WORKERS \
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

if [[ ",${pack_names//[[:space:]]/}," == *,tatoeba-annotations,* ]]; then
  word_path='/entry/jmdict/1157170?kind=sentence'
  sentence_path='/sentence/tatoeba/165582'
  word_page=$(curl --fail --silent --show-error --max-time 10 "$origin$word_path")
  if [[ "$word_page" != *'href="/sentence/tatoeba/'* ]]; then
    printf 'Tatoeba examples missing from %s\n' "$word_path" >&2
    exit 1
  fi
  sentence_page=$(curl --fail --silent --show-error --max-time 10 "$origin$sentence_path")
  if [[ "$sentence_page" != *'href="/entry/jmdict/1157170"'* ]]; then
    printf 'Annotated word link missing from %s\n' "$sentence_path" >&2
    exit 1
  fi
  printf 'Tatoeba examples and annotated word links found on %s and %s\n' "$word_path" "$sentence_path"
fi

if [[ ",${pack_names//[[:space:]]/}," == *,embeddings,* ]]; then
  page=$(curl --fail --silent --show-error --max-time 10 "$origin/models/embeddings")
  for credit in 'Gemini Embedding 2' 'creativecommons.org/licenses/by-sa/4.0/'; do
    if [[ "$page" != *"$credit"* ]]; then
      printf 'Embedding credit missing from %s\n' "$origin/models/embeddings" >&2
      exit 1
    fi
  done
fi

if [[ ",${pack_names//[[:space:]]/}," == *,speech,* ]]; then
  sample="$(dirname -- "${BASH_SOURCE[0]}")/../corpora/speech/samples/recordings.jsonl"
  read -r source ref key query < <(node --input-type=module -e '
    import { readFileSync } from "node:fs";
    const [, firstRecording] = readFileSync(process.argv[1], "utf8").split("\n");
    const { source, ref, key, text } = JSON.parse(firstRecording);
    if (!source || !ref || !key || !text) throw new Error("Incomplete speech sample record");
    console.log(encodeURIComponent(source), encodeURIComponent(ref), key, encodeURIComponent(text));
  ' "$sample")
  for path in "/sentence/$source/$ref" "/search?kind=sentence&q=$query"; do
    page=$(curl --fail --silent --show-error --max-time 10 "$origin$path")
    if [[ "$page" != *"https://media.jargon.io/$key.mp3"* ]]; then
      printf 'Recording missing from %s\n' "$path" >&2
      exit 1
    fi
  done
fi
