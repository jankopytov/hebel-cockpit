# Hebel-Labor (Papiermodus)

**Neu:** `./start.sh` startet das Labor mit 20 Konten à 100 € Spielgeld, die verschiedene Strategien auf denselben Kursen von bis zu 40 KuCoin-Märkten testen. Zwei Konten mit Stern steigen ohne Grund ein und dienen als Kontrolle. Die Rangliste siehst du in der App im Reiter **Bot** und mit `./bericht.sh`. Die Konten und ihre Regeln stehen in `variants.default.json` (Kopie als `variants.json` zum Ändern). Der frühere Einzel-Bot ist weiter als `node bot.js` verfügbar.

Unten steht die Beschreibung des Einzel-Bots; sie gilt für jedes Konto des Labors sinngemäß (gleiche Schutzregeln und Kosten).


Handelt mit **virtuellem Geld** (Start: 100 €) nach den Empfehlungen deines Cockpits. Er kann **kein echtes Geld bewegen**: Es gibt keinen Live-Modus und keinen Zugang zu deinem KuCoin-Konto. Er liest nur öffentliche Kurse von KuCoin.

## Was der Bot tut
Alle 5 Minuten wertet er BTC, ETH, SOL und XRP aus (Technik auf 4 Zeitebenen, Muster, wie im Cockpit). Er steigt nur ein, wenn die Sicherheit mindestens 65 % beträgt und alle Schutzregeln passen. Jede Minute prüft er offene Positionen auf Stop, Ziel und Liquidation. Alles wird mit Gebühren (0,1 % je Seite), Schlupf und Zinsen gerechnet, also eher pessimistisch.

Schutzregeln (in `config.example.json`): höchstens 1,5 % Konto-Risiko je Trade, Hebel 2 bis 5, höchstens 2 Positionen, höchstens 4 Trades pro Tag, Pause nach 5 % Tagesverlust, Notbremse bei 25 % Gesamtverlust, 6 Stunden Wartezeit je Markt, Stop wandert auf den Einstieg, sobald der Trade 1 R im Plus ist.

## Starten (im Terminal auf dem Mac mini)
```
cd ~/Projekte/trading/bot
./start.sh
```
Das Fenster offen lassen. Stoppen mit Strg+C. Der Stand bleibt gespeichert und wird beim nächsten Start fortgesetzt.
Nur einmal kurz testen: `./start.sh --once`. Konto zurücksetzen: `./start.sh --reset`.

## Ergebnisse ansehen
```
./bericht.sh
```
Zeigt Kennzahlen im Terminal und öffnet eine Seite mit Kurve und allen Trades. Rohdaten: `data/log.txt` (jede Entscheidung mit Begründung) und `data/trades.csv` (für Excel).

## Dauerhaft laufen lassen (startet von selbst, auch nach Neustart)
```
mkdir -p ~/Projekte/trading/bot/data
cp ~/Projekte/trading/bot/de.hebel.bot.plist.example ~/Library/LaunchAgents/de.hebel.bot.plist
launchctl load ~/Library/LaunchAgents/de.hebel.bot.plist
```
Beenden: `launchctl unload ~/Library/LaunchAgents/de.hebel.bot.plist`. Der Mac darf nicht in den Ruhezustand gehen (Systemeinstellungen, Energie: Ruhezustand verhindern).

## Einstellungen ändern
Kopiere `config.example.json` nach `config.json` und ändere nur die Zeilen, die du willst. Beispiel: mehr Märkte oder `"minConfidence": 70` für strengere Einstiege.

## KI-Gegenprüfung (optional, kostet etwas Guthaben)
1. `cp .env.example .env` und dort dein App-Token eintragen (steht in `~/.hebel-app-token`).
2. In `config.json`: `"ai": { "enabled": true }`.
Dann prüft die KI jeden Einstieg zusätzlich, höchstens alle 30 Minuten je Markt. Nur wenn Regeln und KI einig sind, wird eingestiegen.

## Anzeige in der App
Der Bot sendet alle 15 Minuten und bei jedem Trade seinen Stand an deinen Server. In der App gibt es dafür den Reiter **Bot** (auch am Handy und für deinen Partner): Konto mit Kurve, offene Positionen, Einschätzung der Märkte, letzte Trades und Kennzahlen. Das Token liest der Bot aus `~/.hebel-app-token`, oder aus `.env` (`HEBEL_TOKEN`). Abschalten: in `config.json` `"app": { "push": false }`.

## Wie du das Ergebnis bewertest
Mindestens 30 Trades über mehrere Wochen abwarten. Wichtig sind nicht einzelne Gewinne, sondern: Profitfaktor über 1,2, Erwartung pro Trade über 0 R nach Gebühren, größter Rückgang unter 15 %. Bleibt das Konto im Minus oder kaum bewegt, ist das die ehrliche Antwort: Dann echtes Geld nicht einsetzen.

## Grenzen
Papierhandel ist nie ganz realistisch: echte Füllungen, Ausfälle der Börse und Kursprünge können schlechter sein. USDT wird 1:1 als Euro angesetzt. Keine Anlageberatung. Hebelprodukte können zum Totalverlust führen.
