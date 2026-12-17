# herdr-mods

Eigene Mods für die Herdr-App: ein Ordner pro Mod, jeweils mit `mod.json` und den
zugehörigen Dateien. Das Repo enthält nur die Mods. Layout, Tastenbelegung,
Einstellungen und die Usage-Helferskripte liegen weiterhin in
[`herdr-zima`](https://github.com/ysamjo/herdr-zima).

## Struktur

```text
mods/
  <name>/
    mod.json        Platzierung, Overlay und Titel
    main.js         GPUI-Kit-View (oder leerer Platzhalter bei Status-Mods)
    ...             weitere Dateien des Mods (SVGs, Hilfsskripte)
install.sh          verlinkt Mods nach $HERDR_APP_HOME/mods
AGENTS.md           Hinweise für Agenten
```

`gpui-kit.d.ts`, `jsconfig.json` und Sicherungsdateien (`*.bak-*`) werden nicht
versioniert.

## Mods

| Mod | Zweck |
| --- | --- |
| `agent-usage` | Kopfloses Usage-Panel in der rechten Sidebar: AGY, Cloudflare, Freebuff und Freepi. Lädt die Werte über `/config/.local/bin/agy-usage`, `cf-usage`, `freebuff-usage` und `freepi-usage`. |
| `agents-zima` | Ehemaliger eigener Agenten-Block. Im Layout nicht mehr eingetragen; die Agenten kommen heute aus `spaces-zima`. |
| `auto-adopt` | Holt Terminals, die nicht Herdr gestartet hat, ins Fenster und legt sie passend zum Arbeitsordner in Spaces/Tabs ab. |
| `chrome-zima` | Sidebar-Kopf mit Logo, Suche und Sidebar-Schalter. Enthält den AGY-Quota-Guard: wechselt bei vollem AGY-Kontingent automatisch das Konto. |
| `codebuddy-status` | Status-Brücke CodeBuddy → Herdr per OSC 7501. Hooks werden mit `node mods/codebuddy-status/status.mjs install` eingetragen. |
| `floats-zima` | Schwebende Tool-Fenster: Lazygit, htop und eine Scratch-Shell im aktuellen Ordner. |
| `freebuff-status` | Status-Brücke Freebuff → Herdr per OSC 7501. Liest Freebuffs Chat-Log, damit Freebuff-Panes in Herdr `working/done/blocked/idle` zeigen. |
| `handoff` | Dialog: Aufgabe mit Kontext an eine andere CLI auf einem Ziel-Rechner übergeben. |
| `hcfind` | Suche über alle Terminals (live und beendet) in Bildschirm und Scrollback. Öffnet sich als Overlay (`mod.open:hcfind`). |
| `new-menu-zima` | Menü für neues Space, Tab oder Pane; zeigt bekannte Agenten je Rechner. |
| `project-picker` | Ordner- und CLI-Auswahl für ein neues Projekt (`cmd-o` im Zima-Layout). |
| `spaces-zima` | Workspace-Liste mit Avataren, Worktrees, Maschinen-Gruppen, Drag-Reorder und Agenten je Workspace. |
| `tabs-zima` | Tab-Leiste mit Agenten-Titeln, Werkzeugknöpfen und eigenen Fensterknöpfen. Liefert außerdem `tabs-zima.split`, `.files` und `.changes` sowie die Panel-Erinnerung je Space. |
| `worktree-zima` | Worktree-Dialog über die Zima-CLI: neu, öffnen, entfernen. |
| `zima-menu` | Kontextmenü für Pane, Tab, Space und global, mit eigenen Symbolen für CodeBuddy, Freebuff und Perch. |

## Installation

```bash
./install.sh                    # alle Mods
./install.sh hcfind handoff     # nur bestimmte Mods
```

Das Skript nutzt `$HERDR_APP_HOME` (Standard `~/.config/herdr-app`) und verlinkt
jeden Mod nach `$HERDR_APP_HOME/mods/<name>`. Echte Ordner oder Dateien an diesen
Zielen werden vorher nach `$HERDR_APP_HOME/.backups/<Zeitstempel>/` verschoben.
Mods werden nur verlinkt, nicht kopiert, damit Repo und Konfiguration synchron
bleiben.

Nach dem Verlinken prüft das Skript alle installierten Mods mit `herdr-app check`,
falls `herdr-app` gefunden wird (PATH, `~/.local/bin/herdr-app` oder
`/Applications/Herdr.app/Contents/MacOS/Herdr`).

## Abhängigkeiten und Hinweise

- **Herdr:** Die Views brauchen die Herdr-App mit GPUI-Kit. Viele Mods rufen
  zusätzlich die CLI `hc` auf (`hcfind`, `handoff`, `floats-zima`,
  `spaces-zima`, `auto-adopt`, `chrome-zima`, `zima-menu`).
- **Usage-Skripte:** `agent-usage` erwartet die Skripte aus
  `herdr-zima/scripts/` unter `/config/.local/bin/`
  (`agy-usage`, `cf-usage`, `freebuff-usage`, `freepi-usage`). Die
  Cloudflare-Zugangsdaten liegen außerhalb des Repos in
  `/config/.cloudflare-usage.json`.
- **CodeBuddy-Status:** `node mods/codebuddy-status/status.mjs install` trägt die
  Hooks in `~/.codebuddy/settings.json` ein und registriert das Programm in
  `programs.json`. `doctor` und `uninstall` stehen ebenfalls bereit.
- **Freebuff-Status:** `node mods/freebuff-status/status.mjs install` schreibt den
  Wrapper `~/.local/bin/freebuff` und registriert das Programm in
  `programs.json`. Der Watcher folgt dem Freebuff-Prozess auch dann, wenn
  Freebuff in einen anderen Chat-Ordner wechselt.
- **Pfade:** Einige Mods sind auf die eigene Umgebung zugeschnitten
  (`zima-orca`, `/home/andreas/projects/ysamjo`, `/Users/family/Developer`,
  `/config/...`). Für einen anderen Rechner diese Pfade in den Mods anpassen.
- **Layout:** `tabs-zima` ist im Zima-Layout ausgeblendet, bleibt aber geladen,
  weil es Split-, Datei- und Changes-Befehle bereitstellt. `agents-zima` ist
  ungenutzt.

## Herkunft

`freebuff-status` stammt aus
[essence-s/herdr-status-plugins](https://github.com/essence-s/herdr-status-plugins)
(MIT-Lizenz, siehe `mods/freebuff-status/LICENSE`). Die lokale Fassung enthält
eine Anpassung in `freebuff-watcher.mjs`, damit der Status nach einem
Chat-Wechsel des laufenden Freebuff-Prozesses weiterläuft.

Die übrigen Mods sind eigene Anpassungen für die Herdr-App.
