# AGENTS.md — herdr-mods

Sammlung eigener Mods für die Herdr-App. Kein Build, kein Paketmanager: je Mod ein
Ordner unter `mods/<name>/` mit `mod.json` und JavaScript-Dateien.

## Aufbau

- `sidebar-zima` — ein Mod für drei Layout-Teile (`props.part`: `chrome`, `spaces`,
  `usage`). Die Teile liegen in `parts/chrome.js`, `parts/spaces.js` und
  `parts/usage.js`; `main.js` wählt den Teil über `props`. Geteilte Helfer:
  `lib/util.js` (`find`, `narrow`); Bilder: `icons/`.
- `status-zima` — Status-Brücken für CodeBuddy (`codebuddy/`), Freebuff
  (`freebuff/`) und Cline (`cline/`). `main.js` ist nur ein leerer Platzhalter
  für Herdr. CodeBuddy und Cline teilen `lib/report.mjs` (OSC 7501) und binden es
  mit `createReporter(app, envVar)` an ihren Namen.
- `zima-menu` — ein Mod für die Ansichten unter `views/` (`menu.js`, `picker.js`,
  `worktree.js`, `handoff.js`, `controller.js`); `main.js` wählt die Ansicht über
  `props.view`. Geteilter Helfer: `lib/icons.js` (`cliIcon`).
- `tabs-zima` — nur die Befehle `split` und `open-usage` über `nextCommand()`.
- `auto-adopt` — adoptiert fremde Terminals und meldet `work.width`.
- `hcfind` — Suche über alle Terminals.

## Regeln

- Ein Mod pro Ordner; Namen nicht umbenennen, ohne `layouts/zima.json`,
  `keys.json` und `programs.json` in `herdr-zima` bzw. der laufenden Konfiguration
  anzupassen. Die Umstellung steht in `README.md`.
- `gpui-kit.d.ts`, `jsconfig.json` und Sicherungsdateien (`*.bak-*`) nicht
  committen.
- Mods nur über `./install.sh` verlinken, nicht nach `~/.config/herdr-app` kopieren.
- Status-Skripte nach einer Umstellung mit `node .../status.mjs install` neu
  einrichten; sie schreiben Wrapper, Hooks und Programm-Icons.
- `freebuff` in `status-zima` stammt aus
  [essence-s/herdr-status-plugins](https://github.com/essence-s/herdr-status-plugins)
  (MIT). Lizenz in `mods/status-zima/LICENSE` erhalten.
- Änderungen auf Deutsch beschreiben, wenn der Rest der Datei deutsch ist.

## Prüfungen

```bash
bash -n install.sh
node --input-type=module --check < mods/<name>/main.js
HERDR_APP_HOME=/tmp/herdr-mods-test ./install.sh
herdr-app check ~/.config/herdr-app/mods/<name>   # falls herdr-app installiert ist
```

Die Mods brauchen die Herdr-App; `node --check` prüft nur die Syntax der
JavaScript-Dateien.
