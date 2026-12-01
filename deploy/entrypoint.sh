#!/bin/sh
# Volumes montados de fora (Fly.io, e às vezes o Docker) chegam com dono root.
# Acerta o dono da pasta de dados e só então roda o servidor como "node".
set -e
DATA="${DATA_DIR:-/data}"
UPDATES="${UPDATES_DIR:-$DATA/updates}"
mkdir -p "$DATA" "$UPDATES"
if [ "$(id -u)" = "0" ]; then
  chown -R node:node "$DATA" "$UPDATES"
  exec su-exec node "$@"
fi
exec "$@"
