# Übergabe für die neue Sitzung (bitte zuerst lesen)

Nutzer: Deutsch sprechen, kurz und klar, ohne Fachjargon. Ziel: eigenes Hebel-/Krypto-/Aktien-Terminal für den Nutzer und seinen Partner (nur Eigenbedarf), überall mit Live-Daten erreichbar.

## Aufgabe jetzt
1. Dieses Projekt (Ordner `hebel-pro`, aus `hebel-pro.zip`) ins angehängte GitHub-Repository hochladen (Branch main).
2. GitHub Pages einschalten. Der Workflow liegt schon in `.github/workflows/pages.yml` (veröffentlicht den Ordner `web/`). Repository ist privat: Pages für private Repos braucht je nach GitHub-Tarif einen bezahlten Plan. Wenn nicht möglich, Repository öffentlich machen ist erst nach Rückfrage und Hinweis erlaubt (Einstellungen liegen im Browser, aber keine Schlüssel im Repository speichern).
3. Dem Nutzer die feste Adresse geben (Laptop und Handy).
4. Danach Server (Cloudflare Worker, Ordner `worker/`) einrichten für Aktien, News und Fragefeld. Das braucht Zugänge, die nur der Nutzer anlegen kann: Cloudflare-Konto (kostenlos), Twelve-Data-Schlüssel, Anthropic-Schlüssel, ein selbst gewähltes App-Token. Schlüssel NIE im Chat oder im Repository, nur per `wrangler secret put`. Schritte stehen in `README.md`. Danach in der App unter Einstellungen die Server-Adresse und das Token eintragen und `ALLOWED_ORIGIN` auf die Pages-Adresse setzen.
5. Wenn der Nutzer einen Computer per Remote Control freigibt, darf ich seinen Browser dafür nutzen. Er meldet sich selbst bei GitHub an.

## Stand des Projekts (fertig, getestet)
- `web/index.html` + `web/js/*.js`: Terminal mit Live-Kursen (Binance-WebSocket, EUR-Paare; Ausweichquelle Kraken), Märkteliste, Chart mit Mustern, Volumen und Fadenkreuz, Trade-Ticket (Stop, Hebel, Ziel, Liquidation, Risikogrenze), Positionen pro Börse mit Zusammenlegung, Alarme, Log.
- `analysis.js` + `lage.js`: Lagebild über 15m/1h/4h/1d (Tendenz, Verlässlichkeit max. 85 %, Spannen 24 h/7 d, Gründe dafür/dagegen) und Analyse-Check im Ticket (Ziel-vor-Stop-Wahrscheinlichkeit per Simulation).
- `strategies.js` + `scenarios.js`: Plan A (65/35, 4x/10x) und Plan B (Sonde 25 %, Rücksetzer ≤102, Ausbruch ≥115,5) mit 7 Szenarien und Monte Carlo.
- `patterns.js`: Mustererkennung mit Rückblick-Test pro Markt.
- `worker/src/index.js`: Cloudflare Worker (/api/health, /quotes, /candles, /news, /ask; Standardmodell `claude-fable-5-2`).
- Tests: `npm test` oder `node --test test/*.test.js` (37 grün). Einzeldatei bauen: `node scripts/build.js` → `dist/standalone.html`.
- Zustand liegt im Browser (localStorage `hebel-cockpit-v3`), Sicherung enthält kein Token.

## Grenzen (ehrlich bleiben)
- Keine Prognosen, nur statistische Einordnung. Keine Gewinnzusagen. Hebelprodukte können zum Totalverlust führen.
- Live-Feeds konnte ich in der alten Sitzung nicht gegen echte Börsen testen (Netz gesperrt). Nach dem Veröffentlichen im echten Browser prüfen (Status oben "Live · Binance").
- Aktien (z. B. SPCX) gibt es nur über den Server (Twelve Data).

## Offene Wünsche des Nutzers
- Restliche Nachricht des Partners kommt noch.
- Mögliche spätere Ausbauten: Handy-Alarme über den Server, Steuer-Export (CSV) aus dem Log, Tages-Verlustlimit, Korrelationswarnung, Short-Strategien.
