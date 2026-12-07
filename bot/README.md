# Mein Bot

`./start.sh` startet **Mein Bot**: ein Papierkonto mit 1.000 € Spielgeld, das den Empfehlungen der App folgt (nur Favoriten). Er kauft mit dem vorgeschlagenen Hebel und Betrag und setzt Stop-Loss und Take-Profit. Alles ist Spielgeld, es gibt keinen Zugang zu einem Börsenkonto. Regeln: `meinbot.default.json` (eigene Änderungen in `meinbot.json`). Zurücksetzen: `./start.sh --reset`. Das alte Labor mit allen Test-Konten startet weiterhin mit `./labor.sh`; die Beschreibung darunter gilt für das Labor.

# Hebel-Labor (Papiermodus)

**Das Labor** (`./start.sh`) startet 38 Konten à 1.000 € Spielgeld, die verschiedene Strategien auf denselben Kursen von bis zu 40 KuCoin-Märkten testen. Acht Konten mit Stern steigen ohne Grund ein (Zufalls-Kontrolle): Nur wer sie klar schlägt, hat mehr als Glück. Die Rangliste siehst du in der App im Reiter **Bot** (Unterreiter Rangliste, Auswertung, Rückrechnung, Betrieb) und mit `./bericht.sh`. Konten und Regeln stehen in `variants.default.json` (Kopie als `variants.json` zum Ändern). Der frühere Einzel-Bot ist weiter als `node bot.js` verfügbar.

## Was das Labor zusätzlich kann (Stand Dezember 2026)
**Rückrechnung** (`./replay.sh`, dauert etwa 10 Minuten): spielt alle Strategien auf den echten 5-Minuten-Kerzen der letzten 180 Tage durch, auf allen Rechnerkernen. Dazu 50 Zufalls-Konten als Vergleich. Die ersten 60 % des Zeitraums sind „Übung“, der Rest „Test“ und wurde nie zum Einstellen benutzt. Ergebnis: `data/replay.json` und der Unterreiter **Rückrechnung** in der App. Die Notbremse (Stopp bei 25 % Gesamtverlust) ist in der Rückrechnung bewusst abgeschaltet, damit jedes Konto den ganzen Zeitraum durchläuft und vergleichbar bleibt; der Rückgang wird trotzdem ausgewiesen. Mit `--days 365`, `--only aktiv,trend`, `--controls 80` änderbar.

**Statistik**: Jedes Konto bekommt eine 95-%-Spanne für den Ø Gewinn je Trade (Bootstrap), den Vergleich mit den Zufalls-Konten, eine Korrektur für die vielen gleichzeitigen Tests (Benjamini-Hochberg) und eine **Ampel**: grün = belastbar (Gewinn nach Kosten, Spanne über null, klar besser als Zufall, auch im Testzeitraum im Plus), gelb = unsicher (z. B. unter 30 Trades), rot = Zufall.

**Realistischere Simulation**: echte Geld-Brief-Spanne je Markt, Schlupf wächst mit der Ordergröße im Verhältnis zum Tagesumsatz, 5 Minuten Verzögerung zwischen Signal und Einstieg (nur Rückrechnung), KuCoin-Liquidation nach Schuldenquote, Leihbarkeit je Markt aus der öffentlichen Liste (ohne Leihe kein Short bzw. kein Long mit Hebel), Hebel-Grenze je Markt, eigener Zinssatz für Shorts. Die genauen Leih-Zinsen gibt KuCoin nur mit Konto heraus; `costs.interestPerDay` und `costs.interestShortPerDay` in `config.json` sind vorsichtige Schätzungen. Konto „Aktiv, Limit-Einstieg“ testet Limit-Aufträge.

**Bessere Strategien** (jeweils als eigenes Konto zum Vergleichen): Marktphase (Trend oder Seitwärts), BTC-Richtung als Filter, Gesamtrisiko aller offenen Positionen begrenzt, Termin-Sperre (US-Zinsentscheid, Arbeitsmarktbericht; eigene Termine in `events.json`: `[{"t":"2026-12-10T13:30:00Z","name":"CPI","beforeH":1,"afterH":2}]`), Teilgewinn, Zeitausstieg, Ausstieg bei Gegensignal. **Parameter-Suche** (`./suche.sh`): wählt Einstellungen nur auf einem Übungsabschnitt und prüft sie auf dem nächsten ungesehenen Abschnitt (walk-forward). So sieht man, ob Feinabstimmung echt hilft oder nur die Vergangenheit auswendig lernt.

**KI-Konto**: Die Regeln liefern Kandidaten, die KI prüft jeden mit deinem Wissen aus `wissen.md` (in einfachen Sätzen schreiben, wird bei jeder Frage mitgeschickt). Eigenes Tagesbudget (`ai.budgetPerDay`, Standard 0,30 €), höchstens 3 Fragen je Durchlauf und 40 am Tag. Ist das Budget weg, steigt das Konto nicht mehr ein. Kosten werden aus den gemeldeten Token geschätzt.

**Betrieb**: `./autostart.sh an` richtet den Autostart ein (startet nach Neustart und Absturz neu, hält den Mac wach), `./autostart.sh aus` entfernt ihn. Tägliche Sicherung in `data/backup/` (14 Tage), jeder Trade zusätzlich in `data/trades.jsonl`, Log wird rotiert. Selbstschutz: bei veralteten Kursen oder wiederholten Abruffehlern gibt es keine neuen Einstiege (offene Positionen werden weiter überwacht), Kurssprünge über 25 % werden erst nach drei Bestätigungen geglaubt, Not-Aus durch Anlegen der Datei `data/STOP`. Der Zustand erscheint in der App unter Betrieb („Labor gesund“).

**Probemodus für echte Orders** (`dryrun.js`): für das Konto „Aktiv“ wird berechnet, welche Aufträge bei KuCoin nötig wären (Einsatz übertragen, Markt-Auftrag mit Auto-Leihen, Stop, Ziel, Rückzahlung) und ob die Börse sie annehmen würde (Mindestmenge, Leihbarkeit, Hebel). Alles landet nur in `data/dryrun.jsonl`. **Es wird nichts gesendet, es gibt keine Schlüssel, und ein Live-Modus ist absichtlich nicht gebaut.** Vor echtem Geld wären nötig: ein eigener, nur für Handel freigegebener API-Schlüssel ohne Auszahlungsrecht (von dir erstellt), ein Abgleich der Positionen mit der Börse (`reconcile` ist vorbereitet), ein Not-Aus und mehrere Wochen Papierhandel mit grünen Ampeln.

Unten steht die Beschreibung des Einzel-Bots; sie gilt für jedes Konto des Labors sinngemäß (gleiche Schutzregeln und Kosten).


Handelt mit **virtuellem Geld** (Start: 1.000 €, einstellbar in `config.json` mit `"startCapital"`) nach den Empfehlungen deines Cockpits. Er kann **kein echtes Geld bewegen**: Es gibt keinen Live-Modus und keinen Zugang zu deinem KuCoin-Konto. Er liest nur öffentliche Kurse von KuCoin.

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

## Zwei Experimente (Aufteilung des Labors)
Das Labor ist in zwei getrennte Experimente gegliedert (in der App im Reiter **Bot** oben umschaltbar; die Beschreibung steht in `experimente.json`, jedes Konto trägt in `variants.default.json` das Feld `lab`). Jedes Experiment wird nur mit den eigenen Zufalls-Konten verglichen.

**Experiment 1 · Technik-Labor (Datensammlung):** 30 Strategie-Konten auf Chart-Technik, 8 Zufalls-Konten. Konten bleiben vorab festgelegt unverändert, mindestens 8 Wochen, Bewertung ab 30 Trades.

**Experiment 2 · Nachrichten- und Szenarien-Labor** (`newslab.js`): Alle 5 Minuten fragt das Labor über deinen Server die Meldungen zu den 12 größten Märkten ab. Jede neue, frische Meldung ab 40 von 100 Punkten (Wichtigkeit wie in der News-Seite der App) wird **vermessen**: Kurs im Moment der Meldung, dann nach 15 Minuten, 1, 4 und 24 Stunden (`data/news-events.jsonl`; Auswertung „Richtung stimmt“ und Ø Bewegung in der App). Ab 55 Punkten mit klarer Richtung steigen vier Konten ein, mit Ausstieg spätestens nach 6 Stunden: *Richtung der Meldung*, *Meldung + Fazit einig* (Fazit = Technik plus Nachrichten wie in der App), *Meldung + Fazit + KI*, *Gegenrichtung*. Vier Zufalls-Konten steigen zu denselben Zeitpunkten in zufälliger Richtung ein. Nachrichten lassen sich nicht rückwirkend testen (Quellen liefern nur die letzten Tage), deshalb läuft dieses Experiment nur live und braucht Geduld.

## Datenquelle der App
In der App (Einstellungen, „Datenquelle“) sind Kurse und Charts jetzt standardmäßig von **KuCoin** (in USDT), über deinen Server, weil der Browser KuCoin nicht direkt abfragen darf. Binance bleibt als Auswahl und als automatische Ausweichquelle. Der Server hat dafür die Route `/api/kc` (Kurse alle 8 Sekunden, nur bei offener Seite).

## Echte Gebühr und Zinsen aus deinem KuCoin-Konto (Nur-Lese-Schlüssel)
Ohne Schlüssel rechnet das Labor mit Schätzungen (0,1 % Gebühr, Zinsen 0,1 % bzw. 0,15 % am Tag). Mit einem **Nur-Lese-Schlüssel** liest es deine echte Gebührenstufe und die aktuellen Zinssätze (alle 6 Stunden) und rechnet damit.

1. Bei KuCoin einloggen, oben rechts auf dein Profil, dann **API-Verwaltung** (API Management), dann **API erstellen**.
2. Name zum Beispiel `hebel-labor-lesen`. Eine **Passphrase** ausdenken und merken (sie ist nicht dein Login-Passwort).
3. Rechte: **nur „Allgemein“ (General)** anhaken. **Nicht** Spot-Handel, Margin-Handel, Futures-Handel, Übertragung oder Auszahlung.
4. Optional, aber empfohlen: **IP-Beschränkung** auf die öffentliche Adresse deines Mac mini (die zeigt `curl https://api.ipify.org`). Dann funktioniert der Schlüssel nirgendwo sonst.
5. Mit 2-Faktor bestätigen. KuCoin zeigt **Schlüssel (Key) und Secret nur einmal an**: sofort kopieren.
6. Auf dem Mac mini die Datei `bot/.env` öffnen (falls sie fehlt: `cp .env.example .env`) und die drei Zeilen ausfüllen: `KUCOIN_KEY=…`, `KUCOIN_SECRET=…`, `KUCOIN_PASSPHRASE=…`. Liegt dein Konto bei **KuCoin EU**, zusätzlich `KUCOIN_API=https://api.kucoin.eu`.
7. Prüfen mit `./konto.sh`: Es zeigt deine Gebühr und die Zinssätze. Danach das Labor neu starten (Strg+C, `./start.sh`). Im Log steht „Sätze aus deinem Konto übernommen“, in der App unter Bot → Auswertung steht bei Gebühr und Zinsen „dein Konto“.

Sicherheit: `account.js` kennt nur GET-Anfragen auf vier feste Lese-Adressen (Gebühren, Zinsen), keine Orders, keine Übertragung, keine Auszahlung (ein Test prüft das). Der Schlüssel liegt nur in `bot/.env` (steht in `.gitignore`), wird nie ausgegeben, geloggt oder an den Server gesendet. Den Schlüssel nie im Chat zeigen. Bei Verdacht bei KuCoin löschen und neu erstellen.

## Dauerhaft laufen lassen (startet von selbst, auch nach Neustart)
```
cd ~/Projekte/trading/bot
./autostart.sh an
```
Prüfen mit `./autostart.sh status`, entfernen mit `./autostart.sh aus`. Der Mac darf nicht in den Ruhezustand gehen (Systemeinstellungen, Energie).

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
