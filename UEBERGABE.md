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


## Stand 2026-12-06 (nach Einrichtung)
- Repository: https://github.com/jankopytov/hebel-cockpit (öffentlich, Branch main). Seite: https://jankopytov.github.io/hebel-cockpit/ (Pages per Actions, baut bei jedem Push).
- Server (Cloudflare Worker `hebel-cockpit-api`): https://hebel-cockpit-api.hebel-cockpit-api.workers.dev. Geheimnisse gesetzt: APP_TOKEN, TWELVEDATA_KEY, ANTHROPIC_KEY. Health meldet quotes/ask = true. `ALLOWED_ORIGIN` = Pages-Adresse + http://localhost:3000.
- Das App-Token liegt nur lokal in `~/.hebel-app-token` (nicht im Repository). Pro Gerät einmal in der App unter Einstellungen eintragen, zusammen mit der Server-Adresse.
- Server ist ohne APP_TOKEN gesperrt (sicher by default). News: Google News, bei 503 Ausweichquelle Bing.
- Lokale Werkzeuge ohne Admin-Rechte: Node in `~/.local/node`, GitHub-CLI in `~/.local/gh` (Pfad: `export PATH=$HOME/.local/node/bin:$HOME/.local/gh/bin:$PATH`). Tests: `npm test` (41 grün).
- Offen: Twelve-Data- und Anthropic-Schlüssel standen im Chat und müssen rotiert werden (neu erzeugen, mit `npx wrangler secret put NAME` im Ordner `worker/` selbst eintragen). Schlüssel nie im Chat.
- Aktien-Vorschläge (Arista und Umfeld) in `web/js/features.js` (`STOCK_PRESETS`). Aktien brauchen den Server für Kurse.
- Partner-Sync gebaut: KV-Namespace `STATE` (id in worker/wrangler.toml), Route /api/state, Einstellungen > "Gemeinsam mit Partner". Fragen-Verlauf wird gemeinsam gespeichert. Partner braucht dieselbe Server-Adresse und dasselbe App-Token (Token nie im Chat weitergeben).
- News ausgebaut: Server-Routen /api/newsall (alle gespeicherten Märkte in einem Aufruf) und /api/macro (Zinsen, Handel/Zölle, Geopolitik, Politik/Regulierung, Konjunktur, Energie; nur Meldungen der letzten 7 Tage, Bing nach Datum sortiert, Google nur als Ausweichquelle). `web/js/nachrichten.js` bewertet Schlagzeilen (Wortzählung, DE/EN) und Themen; `analysis.js` nimmt `news` (Markt) und `macro` (Politik) in Score (±8 bzw. ±5 Punkte), Gründe und Warnhinweise auf; das Lagebild zeigt eine Zeile "Nachrichtenlage"; das Fragefeld bekommt `nachrichtenStimmung` und `politikUndWirtschaft`. Grenze: Wortzählung ist grob, keine Prognose.
- Google News sperrt Cloudflare (503). Bing News ist die Hauptquelle. Yahoo-RSS und CryptoCompare lieferten nichts.
- Einrichtungs-Link: Einstellungen > "Einrichtungs-Link für Partner kopieren" erzeugt `…/hebel-cockpit/#setup=<Daten>` mit Server-Adresse und Token (nur im Teil nach #, wird nie an einen Server gesendet). Öffnet der Partner ihn, wird das Gerät eingerichtet und die Sync eingeschaltet. Der Link darf nur privat verschickt werden. Ohne Server-Adresse und Token zeigt die News-Seite jetzt einen klaren Hinweis statt "Lädt …".
- Kopplungs-Code: Einstellungen > "Kopplungs-Code erzeugen" (Route POST /api/pair/create, mit Token) zeigt einen 8-stelligen Einmal-Code (10 Minuten, in KV). Das neue Gerät tippt ihn bei "Mit Code verbinden" ein (POST /api/pair/redeem, ohne Token, 8 Versuche/Minute je IP) und bekommt das Token vom Server. Standard-Server-Adresse steht in `web/js/teilen.js` (`DEFAULT_API`). Besser als Link oder Chat, weil nichts Geheimes verschickt wird.
- Handy-Oberfläche (max. 700 px): feste Navigation unten mit Icons, schlanke Kopfzeile, Eingaben 16 px (kein Zoom auf iPhone), grosse Tippflächen, Marktliste ohne Volumen, "Aktie hinzufügen" eingeklappt. CSS im Block "Handy" in `web/index.html`.
- News-Seite neu: "Das Wichtigste jetzt" mit Lage je Markt, Filtern (Alle, Wichtig, Meine Märkte, Politik), Sortierung (Wichtigkeit, Neueste) und farbigen Karten. Wichtigkeit (Badge: Sehr wichtig/Wichtig/Beachten/Hintergrund) und Richtung (Rand und Pfeil grün/rot) sind getrennt. Berechnung in `web/js/nachrichten.js`: `rate` (Themenstärke, Wortwahl, Frische, direkter Bezug, Zahl der Quellen, Quelle), `rankAll` (gleiche Geschichten zusammenfassen), `reaction` (gemessene Kursbewegung seit der Meldung aus Kerzen, im Vergleich zur üblichen Schwankung), `assess` (Einschätzung in Worten), `briefing`. `IMPACT` sind Erfahrungswerte (Faustregeln), keine Messung. Knopf "Einschätzung von Claude" schickt Top-Meldungen samt Reaktion an /api/ask und speichert die Antwort im gemeinsamen Verlauf.
- Cache-Schutz: `web/js/version.js` vergleicht die Version der Seitenhülle (meta build) mit der des Skripts und lädt bei Abweichung einmal frisch nach. Beim Veröffentlichen ersetzt der Workflow `__BUILD__` durch die Commit-Nummer (sed in pages.yml); Skripte laden mit `?v=<Commit>`. Die Version steht unten im Footer. Hintergrund: Ein Handy hatte alte Seitenhülle (ohne neue Farben) mit neuem Skript gemischt.
- Startseite "Entscheidung" (`web/js/fazit.js`, Logik `web/js/entscheidung.js`): analysiert alle Märkte der Watchlist und Positionen selbst. Ergebnis je Markt: LONG, SHORT oder ABWARTEN, Wahrscheinlichkeiten (steigt, seitwärts, fällt) in Prozent, Sicherheit in Prozent, Fazit, Gründe, Risiken, Vorschlag (Stop, Ziel 2:1, Hebel, Einsatz, max. Verlust, Chance Ziel vor Stop) und Rat zu offenen Positionen. Die Regelanalyse (Lagebild + Nachrichten + Politik) läuft lokal. Die KI-Gegenprüfung (POST /api/ask mit `format:'json'`, eigener System-Prompt, 3500 Tokens) kreuzt alle Signale; Ergebnis steht in `state.dec` und wird über die Sync geteilt (Schlüssel `dec`), 30 Minuten gültig, 6 Stunden sichtbar. Nur wenn Regeln und KI übereinstimmen gibt es ein klares Signal, sonst ABWARTEN. Einstellung `s.autoAI` schaltet die automatische KI-Prüfung ab (kostet Anthropic-Guthaben). Prozente sind Modellschätzungen (`Decide.probs`), absichtlich vorsichtig.
