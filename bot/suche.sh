#!/bin/sh
# Startet search.js (Rechnung auf allen Kernen, dauert etwa 10 Minuten). Weitere Angaben werden durchgereicht, z. B. --days 365
cd "$(dirname "$0")" || exit 1
NODE="$(command -v node || true)"
[ -z "$NODE" ] && NODE="$HOME/.local/node/bin/node"
exec "$NODE" search.js "$@"
