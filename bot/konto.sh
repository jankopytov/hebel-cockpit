#!/bin/sh
# Prüft deinen Nur-Lese-Schlüssel und zeigt deine Gebühr und die aktuellen Zinssätze (nur Lesen, es wird nichts verändert).
cd "$(dirname "$0")" || exit 1
NODE="$(command -v node || true)"
[ -z "$NODE" ] && NODE="$HOME/.local/node/bin/node"
exec "$NODE" account.js "$@"
