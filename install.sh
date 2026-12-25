#!/usr/bin/env bash
# Verlinkt Mods dieses Repos nach $HERDR_APP_HOME/mods.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HERDR_APP_HOME="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_ROOT="$HERDR_APP_HOME/.backups/$STAMP"

# Mods, die in die konsolidierten Mods aufgegangen sind.
SUPERSEDED=(
  agents-zima
  agent-usage
  chrome-zima
  codebuddy-status
  floats-zima
  freebuff-status
  handoff
  new-menu-zima
  project-picker
  spaces-zima
  worktree-zima
)

usage() {
  cat <<'EOF'
Benutzung: ./install.sh [MOD ...]

Ohne Mod-Namen werden alle Mods aus mods/ verlinkt. Mit Mod-Namen nur diese.
Ziele liegen unter $HERDR_APP_HOME/mods/<name> (Standard: ~/.config/herdr-app).
EOF
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

# Gewünschte Mods einsammeln und prüfen.
mod_names=()
if [[ "$#" -gt 0 ]]; then
  for name in "$@"; do
    if [[ ! -d "$REPO_DIR/mods/$name" ]]; then
      echo "FEHLER: Mod '$name' existiert nicht in $REPO_DIR/mods." >&2
      exit 1
    fi
    mod_names+=("$name")
  done
else
  for mod_dir in "$REPO_DIR"/mods/*/; do
    [[ -d "$mod_dir" ]] || continue
    mod_names+=("$(basename "${mod_dir%/}")")
  done
fi

if [[ "${#mod_names[@]}" -eq 0 ]]; then
  echo "FEHLER: keine Mods in $REPO_DIR/mods gefunden." >&2
  exit 1
fi

# Vorhandenes Nicht-Symlink-Ziel sichern.
backup_if_real() {
  local dest="$1" rel="$2"

  if [[ -e "$dest" && ! -L "$dest" ]]; then
    local backup_dest="$BACKUP_ROOT/$rel"
    while [[ -e "$backup_dest" ]]; do
      backup_dest="${backup_dest}-$$"
    done
    mkdir -p "$(dirname "$backup_dest")"
    mv "$dest" "$backup_dest"
    echo "gesichert: $dest -> $backup_dest"
  fi
}

# Altes Ziel sichern bzw. Symlink entfernen, dann neu verlinken.
link_path() {
  local src="$1" dest="$2" rel="$3"

  backup_if_real "$dest" "$rel"
  if [[ -L "$dest" ]]; then
    rm -f "$dest"
  fi
  ln -s "$src" "$dest"
  echo "verlinkt: $dest -> $src"
}

mkdir -p "$HERDR_APP_HOME/mods"

for name in "${mod_names[@]}"; do
  link_path "$REPO_DIR/mods/$name" "$HERDR_APP_HOME/mods/$name" "mods/$name"
done

# Alte Mod-Ordner aus der Zeit vor der Konsolidierung aufräumen.
if [[ "$#" -eq 0 ]]; then
  for old in "${SUPERSEDED[@]}"; do
    dest="$HERDR_APP_HOME/mods/$old"
    if [[ -L "$dest" ]]; then
      rm -f "$dest"
      echo "entfernt (aufgegangen): $dest"
    elif [[ -e "$dest" ]]; then
      backup_if_real "$dest" "mods/$old"
    fi
  done
fi

# Verlinkte Mods einmal laden und Fehler melden.
HERDR_APP_BIN=""
if command -v herdr-app >/dev/null 2>&1; then
  HERDR_APP_BIN="$(command -v herdr-app)"
elif [[ -x "$HOME/.local/bin/herdr-app" ]]; then
  HERDR_APP_BIN="$HOME/.local/bin/herdr-app"
elif [[ -x "/Applications/Herdr.app/Contents/MacOS/Herdr" ]]; then
  HERDR_APP_BIN="/Applications/Herdr.app/Contents/MacOS/Herdr"
fi

if [[ -n "$HERDR_APP_BIN" ]]; then
  failed=0
  for name in "${mod_names[@]}"; do
    mod_dir="$HERDR_APP_HOME/mods/$name"
    echo "pruefe: $mod_dir"
    if ! "$HERDR_APP_BIN" check "$mod_dir"; then
      echo "FEHLER: check fehlgeschlagen fuer $mod_dir" >&2
      failed=$((failed + 1))
    fi
  done
  if [[ "$failed" -gt 0 ]]; then
    echo "$failed Mod(s) mit Fehlern." >&2
    exit 1
  fi
  echo "Alle Mods in Ordnung."
else
  echo "herdr-app nicht gefunden - Pruefung uebersprungen (PATH, ~/.local/bin/herdr-app, /Applications/Herdr.app)."
fi

echo ""
echo "Status-Brücken nach dem Umstellen einmal neu einrichten:"
echo "  node \"$HERDR_APP_HOME/mods/status-zima/codebuddy/status.mjs\" install"
echo "  node \"$HERDR_APP_HOME/mods/status-zima/freebuff/status.mjs\" install"
echo "  node \"$HERDR_APP_HOME/mods/status-zima/cline/status.mjs\" install"
