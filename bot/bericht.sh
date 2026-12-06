#!/bin/sh
# Zeigt den Bericht im Terminal und oeffnet die Seite mit der Kurve im Browser.
cd "$(dirname "$0")" || exit 1
NODE="$(command -v node || true)"
[ -z "$NODE" ] && NODE="$HOME/.local/node/bin/node"
"$NODE" report.js
"$NODE" report.js --html >/dev/null 2>&1 && [ -f data/report.html ] && open data/report.html
