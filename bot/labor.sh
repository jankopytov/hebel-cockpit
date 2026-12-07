#!/bin/sh
# Startet das ALTE Labor (viele Papier-Konten, nur für Auswertungen) im Papiermodus. Doppelklick geht nicht, im Terminal: ./start.sh
cd "$(dirname "$0")" || exit 1
NODE="$(command -v node || true)"
[ -z "$NODE" ] && NODE="$HOME/.local/node/bin/node"
if [ ! -x "$NODE" ]; then echo "Node.js wurde nicht gefunden. Installiere es von https://nodejs.org (LTS) und starte erneut."; exit 1; fi
exec "$NODE" lab.js "$@"
