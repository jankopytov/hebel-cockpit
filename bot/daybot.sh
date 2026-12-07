#!/bin/sh
# Startet den DAYTRADING-BOT (zweites Papierkonto mit 1000 Euro Spielgeld, kurze Zeitebenen, Tagesschluss). Im Terminal: ./daybot.sh
cd "$(dirname "$0")" || exit 1
NODE="$(command -v node || true)"
[ -z "$NODE" ] && NODE="$HOME/.local/node/bin/node"
if [ ! -x "$NODE" ]; then echo "Node.js wurde nicht gefunden. Installiere es von https://nodejs.org (LTS) und starte erneut."; exit 1; fi
exec "$NODE" meinbot.js --profile=day "$@"
