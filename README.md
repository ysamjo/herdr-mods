# herdr-mods

Eigene Mods für die Herdr-App: ein Ordner pro Mod, jeweils mit `mod.json` und den
zugehörigen Dateien. Zusammenhängende Mods sind zu wenigen Mods konsolidiert;
nur die Teile, die das Zima-Layout gerade verwendet, sind noch enthalten.

Layout, Tastenbelegung, Einstellungen und die Usage-Helferskripte liegen weiterhin in
[`herdr-zima`](https://github.com/ysamjo/herdr-zima).

Englische Fassung: [README.en.md](README.en.md)

## Struktur

```text
mods/
  sidebar-zima/       Sidebar-Kopf, Spaces und Usage-Panel (Teile über props.part)
  status-zima/        Status-Brücken CodeBuddy + Freebuff + Cline
  zima-menu/          Kontextmenü, Projekt-Picker, Worktree- und Handoff-Dialog
  tabs-zima/          Befehle split und open-usage für das Layout
  auto-adopt/         Holt fremde Terminals ins Fenster
  hcfind/             Suche über alle Terminals
install.sh            verlinkt Mods nach $HERDR_APP_HOME/mods
AGENTS.md             Hinweise für Agenten
```

`gpui-kit.d.ts`, `jsconfig.json` und Sicherungsdateien (`*.bak-*`) werden nicht
versioniert.

## Aufbau je Mod

Jeder Mod hat `mod.json` und `main.js` als Einstieg. Bei zusammengelegten Mods
wählt `main.js` nur den Teil bzw. die Ansicht über `props` und reicht an eine
Datei im Unterordner weiter:

```text
mods/sidebar-zima/
  mod.json, main.js       Einstieg: props.part chrome | spaces | usage
  parts/chrome.js         Sidebar-Kopf, Suche, Sidebar-Schalter, AGY-Quota-Guard
  parts/spaces.js         Workspace-Liste mit Agenten
  parts/usage.js          Usage-Panel (AGY, Cloudflare, Freebuff, Freepi, OpenCode)
  lib/util.js             find, narrow (von chrome und spaces geteilt)
  icons/                  cloudflare.svg, freebuff.svg
mods/zima-menu/
  mod.json, main.js       Einstieg: props.view menu | picker | worktree | handoff | controller
  views/                  menu.js, picker.js, worktree.js, handoff.js, controller.js
  lib/icons.js            cliIcon (von allen Ansichten geteilt)
  icons/                  eigene CLI-Glyphen (CodeBuddy, Cline, Freebuff, Perch)
mods/status-zima/
  mod.json, main.js       leerer Platzhalter für Herdr
  lib/report.mjs          OSC-7501-Berichte (von CodeBuddy und Cline geteilt)
  codebuddy/ cline/ freebuff/   Hooks, Watcher und status.mjs je CLI
mods/tabs-zima/           mod.json, main.js
mods/auto-adopt/          mod.json, main.js
mods/hcfind/              mod.json, main.js
```

Regeln:

- `main.js` bleibt dünn: nur Einstieg und Auswahl über `props`.
- Geteilte Helfer eines Mods liegen in `lib/`, Ansichten und Teile in eigenen
  Dateien (`parts/` bzw. `views/`).
- Bilder liegen im `icons/`-Ordner des Mods, das sie zeigt. Pfade, die in
  `programs.json` stehen (`mods/zima-menu/icons/...`,
  `mods/status-zima/cline/cline.svg`, `mods/status-zima/codebuddy/codebuddy.svg`),
  nicht verschieben.
- Mods teilen keinen Code: Helfer gehören in `lib/` ihres Mods, nicht in einen
  anderen Mod.

## Mods

| Mod | Zweck |
| --- | --- |
| `sidebar-zima` | Drei Layout-Teile in einem Mod: `part: "chrome"` = Sidebar-Kopf mit Logo, Suche, Sidebar-Schalter und AGY-Quota-Guard; `part: "spaces"` = Workspace-Liste mit Agenten; `part: "usage"` = Usage-Panel (AGY, Cloudflare, Freebuff, Freepi, OpenCode). |
| `status-zima` | Status-Brücken für CodeBuddy (`codebuddy/`), Freebuff (`freebuff/`) und Cline (`cline/`) per OSC 7501. Die Hooks und Watcher liegen in Unterordnern. |
| `zima-menu` | Ein Mod für vier Dialoge: Kontextmenü (`view: "menu"`, Standard), Projekt-Picker (`view: "picker"`), Worktree-Dialog (`view: "worktree"`) und Handoff-Dialog (`view: "handoff"`). Dazu `view: "controller"` als 0-px-Layout-Block für Tastenkürzel. |
| `tabs-zima` | Schmale Brücke für `tabs-zima.split` (`cmd-t`) und `tabs-zima.open-usage` (`cmd-shift-u`); die Tab-Leiste selbst ist im Layout ausgeblendet. |
| `auto-adopt` | Holt Terminals, die nicht Herdr gestartet hat, ins Fenster und legt sie passend zum Arbeitsordner in Spaces/Tabs ab. Meldet außerdem die Arbeitsbreite als shared `work.width` für die schmale Sidebar. |
| `hcfind` | Suche über alle Terminals (live und beendet) in Bildschirm und Scrollback (`mod.open:hcfind`, `cmd-f`). |

Entfallen sind `agents-zima` (ungenutzt), `new-menu-zima` (nur über die ausgeblendete
Tab-Leiste erreichbar), `floats-zima` (nicht mehr gebraucht) sowie die bisherigen
Einzelmods `chrome-zima`, `spaces-zima`, `agent-usage`, `codebuddy-status`,
`freebuff-status`, `project-picker`, `worktree-zima` und `handoff`. `tabs-zima`
enthält nur noch die zwei genutzten Befehle, nicht mehr die ausgeblendete
Tab-Leiste. Die frühere Breitenmeldung von `floats-zima` übernimmt jetzt
`auto-adopt`.

## Installation

```bash
./install.sh                    # alle Mods
./install.sh hcfind zima-menu   # nur bestimmte Mods
```

Das Skript nutzt `$HERDR_APP_HOME` (Standard `~/.config/herdr-app`) und verlinkt
jeden Mod nach `$HERDR_APP_HOME/mods/<name>`. Echte Ordner oder Dateien an diesen
Zielen werden vorher nach `$HERDR_APP_HOME/.backups/<Zeitstempel>/` verschoben.
Mods werden nur verlinkt, nicht kopiert, damit Repo und Konfiguration synchron
bleiben.

Bei einem vollständigen Lauf entfernt `install.sh` alte Mod-Symlinks der früheren
Einzelmods und sichert echte Altordner. Danach prüft es die installierten Mods mit
`herdr-app check`, falls `herdr-app` gefunden wird (PATH, `~/.local/bin/herdr-app`
oder `/Applications/Herdr.app/Contents/MacOS/Herdr`).

## Konfiguration umstellen

Die neuen Mod-Namen brauchen diese Anpassungen in `herdr-zima` (bzw. in der
laufenden `~/.config/herdr-app`):

**Layout (`layouts/zima.json`):**

- `brand`: `"content": { "mod": "sidebar-zima", "props": { "part": "chrome" } }`
- `spaces`: `"content": { "mod": "sidebar-zima", "props": { "part": "spaces" } }`
- `usage-panel`: `"content": { "mod": "sidebar-zima", "props": { "part": "usage", "bare": true } }`
- Neuer 0-px-Block für den Picker per Tastenkürzel, z. B. neben `auto-adopt`:

```json
{
  "id": "zima-menu-controller",
  "type": "block",
  "content": { "mod": "zima-menu", "props": { "view": "controller" } },
  "size": { "px": 0 },
  "min": 0,
  "max": 0
}
```

- Den Block `floats` entfernen.
- `tabs`, `auto-adopt` und `"terminal_menu": "zima-menu"` bleiben.

**Tasten (`keys.json`):**

- `"cmd-o": "zima-menu.picker"` (statt `mod.open:project-picker`)
- `cmd-g`, `cmd-shift-j` und `cmd-shift-m` (`floats-zima.*`) entfernen.
- `tabs-zima.split`, `tabs-zima.open-usage` und `mod.open:hcfind`
  bleiben unverändert.

**Programme (`programs.json`):**

- CodeBuddy-Icon: `mods/status-zima/codebuddy/codebuddy.svg`
- Cline-Icon: `mods/status-zima/cline/cline.svg` (Programm-Eintrag `cline`, `run: ["cline", "--tui"]`)
- Freebuff- und Perch-Icons bleiben unter `mods/zima-menu/icons/`.

**Status-Brücken nach dem Umstellen neu einrichten:**

```bash
node ~/.config/herdr-app/mods/status-zima/codebuddy/status.mjs install
node ~/.config/herdr-app/mods/status-zima/freebuff/status.mjs install
node ~/.config/herdr-app/mods/status-zima/cline/status.mjs install
```

Danach Freebuff/CodeBuddy/Cline neu starten. Die Skripte aktualisieren auch die
Programm-Einträge mit den neuen Icon-Pfaden und den Freebuff-Wrapper mit dem
neuen Watcher-Pfad.

## Abhängigkeiten und Hinweise

- **Herdr:** Die Views brauchen die Herdr-App mit GPUI-Kit. Viele Mods rufen
  zusätzlich die CLI `hc` auf (`hcfind`, `sidebar-zima`, `auto-adopt`,
  `zima-menu`).
- **Usage-Skripte:** `sidebar-zima` erwartet die Skripte aus
  `herdr-zima/scripts/` unter `/config/.local/bin/`
  (`agy-usage`, `cf-usage`, `freebuff-usage`, `freepi-usage`, `opencode-usage`). Die
  Cloudflare-Zugangsdaten liegen außerhalb des Repos in
  `/config/.cloudflare-usage.json`.
- **CodeBuddy-Status:** `node mods/status-zima/codebuddy/status.mjs install` trägt
  die Hooks in `~/.codebuddy/settings.json` ein und registriert das Programm in
  `programs.json`. `doctor` und `uninstall` stehen ebenfalls bereit.
- **Cline-Status:** `node mods/status-zima/cline/status.mjs install` legt je Event
  ein Hook-Skript `<Event>.bash` in `~/.cline/hooks` ab (Cline führt alle Dateien
  aus, deren Name ohne Endung ein Hook-Event ist; `TaskStart` und `TaskStart.sh`
  von cline-orca-status/pairfob bleiben unberührt) und registriert das Programm
  `cline` in `programs.json`. Events: `TaskStart`/`TaskResume`/`UserPromptSubmit`
  → `working`, `TaskComplete` → `done`, `TaskError` → `done` + Fehler,
  `TaskCancel` → `idle`, `SessionShutdown` → `clear`. `doctor` und `uninstall`
  stehen ebenfalls bereit.
- **Freebuff-Status:** `node mods/status-zima/freebuff/status.mjs install` schreibt
  den Wrapper `~/.local/bin/freebuff` und registriert das Programm in
  `programs.json`. Der Watcher folgt dem Freebuff-Prozess auch dann, wenn
  Freebuff in einen anderen Chat-Ordner wechselt.
- **Pfade:** Einige Mods sind auf die eigene Umgebung zugeschnitten
  (`zima-orca`, `/home/andreas/projects/ysamjo`, `/Users/family/Developer`,
  `/config/...`). Für einen anderen Rechner diese Pfade in den Mods anpassen.

## Herkunft

`freebuff-status` stammt aus
[essence-s/herdr-status-plugins](https://github.com/essence-s/herdr-status-plugins)
(MIT-Lizenz, siehe `mods/status-zima/LICENSE`). Die lokale Fassung enthält eine
Anpassung in `freebuff/freebuff-watcher.mjs`, damit der Status nach einem
Chat-Wechsel des laufenden Freebuff-Prozesses weiterläuft.

Die übrigen Mods sind eigene Anpassungen für die Herdr-App.
