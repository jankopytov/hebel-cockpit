# Hebel-Cockpit Pro

Live-Terminal für Hebel-Positionen: Krypto in Echtzeit (Binance/Kraken-Feed), Aktien über einen eigenen Server, Mustererkennung mit Rückblick, Strategie-Vorlagen mit Szenarien und Monte-Carlo, News zu den Favoriten, Fragefeld mit Claude.
Rechenhilfe, keine Anlageberatung.

## Aufbau

| Teil | Ort | Aufgabe |
|---|---|---|
| Oberfläche | `web/index.html`, `web/js/app.js`, `web/js/features.js` | Terminal, Trade-Ticket, Positionen, Strategien, News |
| Mustererkennung | `web/js/patterns.js` | Doppel-Top/Boden, Schulter-Kopf-Schulter, Dreiecke, Ausbrüche, Kreuze, RSI, Kerzen, Rückblick-Statistik |
| Simulation | `web/js/scenarios.js` | Strategie über Kurspfade, Zinsen, Gebühren, Stop, Liquidation, Monte-Carlo |
| Vorlagen | `web/js/strategies.js` | Plan A und B, Szenarien, aktive Empfehlungen |
| Server | `worker/src/index.js` | Aktienkurse, Kerzen, News, Claude-Fragefeld; hält Schlüssel geheim |
| Tests | `test/*.test.js` | `npm test` (108 Tests, keine Abhängigkeiten) |

Die Rechenmodule sind reine Funktionen ohne Browserbezug und laufen in Node (Tests) und im Browser.

## Lokal starten

```
npm test              # Tests
npm run dev           # Oberfläche unter http://localhost:3000
npm run build         # dist/standalone.html: alles in einer Datei
```
Die Krypto-Kurse laufen sofort. Aktien, News und das Fragefeld brauchen den Server.

## Server einrichten (Cloudflare Worker, kostenlose Stufe reicht)

1. Konto bei Cloudflare, dann `cd worker && npx wrangler login`.
2. Schlüssel setzen:
   - `npx wrangler secret put TWELVEDATA_KEY` (Aktienkurse und Kerzen, Anbieter: twelvedata.com, kostenlose Stufe)
   - `npx wrangler secret put ANTHROPIC_KEY` (Fragefeld, console.anthropic.com)
   - `npx wrangler secret put APP_TOKEN` (ein eigenes langes Passwort, schützt deinen Server vor Fremden)
3. In `wrangler.toml` `ALLOWED_ORIGIN` auf die Adresse deiner Seite setzen (z. B. `https://NAME.github.io`).
4. `npx wrangler deploy`. Die Adresse (`https://…workers.dev`) und den App-Token trägst du in der App unter Einstellungen ein, dort „Verbindung testen“.

Modell fürs Fragefeld: Variable `CLAUDE_MODEL` (Standard `claude-fable-5-2`).
News kommen aus Google-News-RSS und brauchen keinen Schlüssel.

## Veröffentlichen (GitHub Pages)

Repository auf GitHub anlegen, Code pushen, unter Settings → Pages „GitHub Actions“ wählen. Der Workflow `.github/workflows/pages.yml` testet und veröffentlicht `web/`.
Wichtig: Keine Schlüssel in den Code schreiben. Sie gehören nur in `wrangler secret`.

## Grenzen

- Muster sind Wahrscheinlichkeiten. Der Rückblick gilt nur für den jeweiligen Markt und die Kerzenlänge.
- Szenarien sind Rechenbeispiele. Zinsen, Gebühren und Liquidationsregeln müssen mit der eigenen Börse abgeglichen werden.
- Kurse aus öffentlichen Feeds weichen von denen der Handelsplattform ab. Aktienkurse des Anbieters können verzögert und in anderer Währung sein.


## Lagebild und Analyse-Check

Für den gewählten Markt lädt das Terminal vier Zeitebenen (15 Min, 1 Std, 4 Std, Tag) und bewertet Trend, Schwung (RSI, MACD), erkannte Muster (gewichtet nach ihrem Rückblick im jeweiligen Markt) und nahe Niveaus. Daraus entstehen Tendenz, Verlässlichkeit, Einigkeit der Zeitebenen, typische Spannen für 24 Std. und 7 Tage sowie die Gründe dafür und dagegen. Im Trade-Ticket zeigt der Analyse-Check, ob dein Plan mit oder gegen die Lage läuft und wie wahrscheinlich das Ziel vor dem Stop ist (Simulation mit der gemessenen Schwankung). Alles ist eine statistische Einordnung, keine Prognose. Code: `web/js/analysis.js` (getestet in `test/analysis.test.js`), Oberfläche: `web/js/lage.js`.


## Gemeinsam mit dem Partner (Sync)
Positionen, Watchlist, Log, Regeln, Strategie und der Fragen-Verlauf werden über den Server (Cloudflare KV, Bindung `STATE`) abgeglichen, wenn in den Einstellungen "Synchronisieren" an ist. Pro Bereich gewinnt die neuere Änderung, der Fragen-Verlauf wird vereinigt. Pro Gerät bleiben Server-Adresse, Token, Name und Ansicht. Ein neues Gerät übernimmt beim ersten Abgleich die Daten vom Server. Code: `web/js/sync.js` (Logik, getestet in `test/sync.test.js`), `web/js/teilen.js` (Browser), `worker/src/index.js` (`/api/state`).
Einrichtung des Speichers: `cd worker && npx wrangler kv namespace create STATE`, die ausgegebene `id` in `wrangler.toml` eintragen, dann `npx wrangler deploy`.


## Bot (Papiermodus)
Ordner `bot/`: handelt mit 100 virtuellen Euro nach den Empfehlungen des Cockpits, mit echten KuCoin-Kursen und realistischen Kosten. Kann kein echtes Geld bewegen. Anleitung: `bot/README.md`. Start: `cd bot && ./start.sh`, Bericht: `./bericht.sh`.
