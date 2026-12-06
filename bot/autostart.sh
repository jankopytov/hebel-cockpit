#!/bin/sh
# Autostart des Labors auf dem Mac (startet beim Anmelden und nach jedem Absturz neu).
#   ./autostart.sh an       einrichten und starten
#   ./autostart.sh aus      beenden und entfernen
#   ./autostart.sh status   zeigt, ob es läuft
# Legt nur eine Datei in ~/Library/LaunchAgents an. Zum Entfernen genügt "aus".
DIR="$(cd "$(dirname "$0")" && pwd)"
LABEL="de.hebel.labor"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
UID_="$(id -u)"
case "$1" in
  an)
    mkdir -p "$DIR/data" "$HOME/Library/LaunchAgents"
    cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/usr/bin/caffeinate</string><string>-i</string><string>/bin/sh</string><string>$DIR/start.sh</string></array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>$DIR/data/launchd.out.txt</string>
  <key>StandardErrorPath</key><string>$DIR/data/launchd.err.txt</string>
</dict>
</plist>
PL
    launchctl bootout "gui/$UID_/$LABEL" 2>/dev/null
    launchctl bootstrap "gui/$UID_" "$PLIST" && echo "Autostart eingerichtet. Das Labor läuft jetzt im Hintergrund und startet nach jedem Neustart und Absturz von selbst."
    ;;
  aus)
    launchctl bootout "gui/$UID_/$LABEL" 2>/dev/null; rm -f "$PLIST"; echo "Autostart entfernt." ;;
  status)
    if launchctl print "gui/$UID_/$LABEL" >/dev/null 2>&1; then echo "Autostart ist eingerichtet."; launchctl print "gui/$UID_/$LABEL" | grep -E "state|pid" | head -3; else echo "Autostart ist nicht eingerichtet."; fi
    echo "Letzte Zeilen des Logs:"; tail -3 "$DIR/data/log.txt" 2>/dev/null ;;
  *) echo "Benutzung: ./autostart.sh an | aus | status" ;;
esac
