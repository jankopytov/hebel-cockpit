#!/bin/sh
# Startet MEINEN BOT: ein Papierkonto mit 1000 Euro Spielgeld, das den Empfehlungen der App folgt. Im Terminal: ./start.sh
# (Das alte Labor mit vielen Konten startet weiter mit ./labor.sh)
cd "$(dirname "$0")" || exit 1
NODE="$(command -v node || true)"
[ -z "$NODE" ] && NODE="$HOME/.local/node/bin/node"
if [ ! -x "$NODE" ]; then echo "Node.js wurde nicht gefunden. Installiere es von https://nodejs.org (LTS) und starte erneut."; exit 1; fi
exec "$NODE" meinbot.js "$@"
