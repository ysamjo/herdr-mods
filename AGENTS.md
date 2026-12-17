# AGENTS.md — herdr-mods

Sammlung eigener Mods für die Herdr-App. Kein Build, kein Paketmanager: je Mod ein
Ordner unter `mods/<name>/` mit `mod.json` und JavaScript-Dateien.

## Regeln

- Ein Mod pro Ordner; Namen nicht umbenennen, ohne `layouts/` und `keys.json` in
  `herdr-zima` sowie `programs.json` anzupassen.
- `gpui-kit.d.ts`, `jsconfig.json` und Sicherungsdateien (`*.bak-*`) nicht
  committen.
- Mods nur über `./install.sh` verlinken, nicht nach `~/.config/herdr-app` kopieren.
- `freebuff-status` stammt aus
  [essence-s/herdr-status-plugins](https://github.com/essence-s/herdr-status-plugins)
  (MIT). Lizenz in `mods/freebuff-status/LICENSE` erhalten.
- Änderungen auf Deutsch beschreiben, wenn der Rest der Datei deutsch ist.

## Prüfungen

```bash
bash -n install.sh
HERDR_APP_HOME=/tmp/herdr-mods-test ./install.sh
herdr-app check ~/.config/herdr-app/mods/<name>   # falls herdr-app installiert ist
```

Die Mods brauchen die Herdr-App; `node --check` prüft nur die Syntax der
JavaScript-Dateien.
