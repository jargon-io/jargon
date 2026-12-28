#!/bin/sh
set -eu

if [ "${1:-}" = dataset:load ]; then
  shift
  exec node /app/packages/db/src/load-cli.ts "$@"
fi

exec "$@"
