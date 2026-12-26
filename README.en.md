# herdr-mods

My own mods for the Herdr app: one folder per mod, each with `mod.json` and its
files. Related mods are merged into a few mods; only the parts the Zima layout
uses right now are still included.

Layout, key bindings, settings and the usage helper scripts still live in
[`herdr-zima`](https://github.com/ysamjo/herdr-zima).

German version: [README.md](README.md)

## Structure

```text
mods/
  sidebar-zima/       Sidebar header, spaces and usage panel (parts via props.part)
  status-zima/        Status bridges CodeBuddy + Freebuff + Cline
  zima-menu/          Context menu, project picker, worktree and handoff dialog
  tabs-zima/          Commands split and open-usage for the layout
  auto-adopt/         Brings foreign terminals into the window
  hcfind/             Search across all terminals
install.sh            links mods to $HERDR_APP_HOME/mods
AGENTS.md             Notes for agents
```

`gpui-kit.d.ts`, `jsconfig.json` and backup files (`*.bak-*`) are not
versioned.

## Mod layout

Each mod has `mod.json` and `main.js` as its entry. In the merged mods, `main.js`
only picks the part or view from `props` and passes it on to a file in a
subfolder:

```text
mods/sidebar-zima/
  mod.json, main.js       entry: props.part chrome | spaces | usage
  parts/chrome.js         sidebar header, search, sidebar toggle, AGY quota guard
  parts/spaces.js         workspace list with agents
  parts/usage.js          usage panel (AGY, Cloudflare, Freebuff, Freepi, OpenCode)
  lib/util.js             find, narrow (shared by chrome and spaces)
  icons/                  cloudflare.svg, freebuff.svg
mods/zima-menu/
  mod.json, main.js       entry: props.view menu | picker | worktree | handoff | controller
  views/                  menu.js, picker.js, worktree.js, handoff.js, controller.js
  lib/icons.js            cliIcon (shared by all views)
  icons/                  own CLI glyphs (CodeBuddy, Cline, Freebuff, Perch)
mods/status-zima/
  mod.json, main.js       empty placeholder for Herdr
  lib/report.mjs          OSC 7501 reports (shared by CodeBuddy and Cline)
  codebuddy/ cline/ freebuff/   hooks, watcher and status.mjs per CLI
mods/tabs-zima/           mod.json, main.js
mods/auto-adopt/          mod.json, main.js
mods/hcfind/              mod.json, main.js
```

Rules:

- `main.js` stays thin: entry only, selection through `props`.
- Shared helpers of a mod live in `lib/`; parts and views live in their own files
  (`parts/` or `views/`).
- Images live in the `icons/` folder of the mod that shows them. Do not move the
  paths that `programs.json` uses (`mods/zima-menu/icons/...`,
  `mods/status-zima/cline/cline.svg`, `mods/status-zima/codebuddy/codebuddy.svg`).
- Mods do not share code: helpers live in `lib/` of their own mod, not in another
  mod.

## Mods

| Mod | Purpose |
| --- | --- |
| `sidebar-zima` | Three layout parts in one mod: `part: "chrome"` = sidebar header with logo, search, sidebar toggle and AGY quota guard; `part: "spaces"` = workspace list with agents; `part: "usage"` = usage panel (AGY, Cloudflare, Freebuff, Freepi, OpenCode). |
| `status-zima` | Status bridges for CodeBuddy (`codebuddy/`), Freebuff (`freebuff/`) and Cline (`cline/`) via OSC 7501. Hooks and watchers live in subfolders. |
| `zima-menu` | One mod for four dialogs: context menu (`view: "menu"`, default), project picker (`view: "picker"`), worktree dialog (`view: "worktree"`) and handoff dialog (`view: "handoff"`). Also `view: "controller"` as a 0-px layout block for key shortcuts. |
| `tabs-zima` | Small bridge for `tabs-zima.split` (`cmd-t`) and `tabs-zima.open-usage` (`cmd-shift-u`); the tab bar itself is hidden in the layout. |
| `auto-adopt` | Brings terminals that Herdr did not start into the window and places them in spaces/tabs by working folder. Also reports the work width as shared `work.width` for the narrow sidebar. |
| `hcfind` | Search across all terminals (live and ended) in screen and scrollback (`mod.open:hcfind`, `cmd-f`). |

Removed: `agents-zima` (unused), `new-menu-zima` (only reachable via the hidden
tab bar), `floats-zima` (no longer needed) and the earlier single mods
`chrome-zima`, `spaces-zima`, `agent-usage`, `codebuddy-status`,
`freebuff-status`, `project-picker`, `worktree-zima` and `handoff`. `tabs-zima`
now holds only the two commands used, not the hidden tab bar. `auto-adopt` now
takes over the width report that `floats-zima` sent before.

## Usage panel (`sidebar-zima`, `part: "usage"`)

One headless card in the right sidebar, with no panel heading:

- **AGY (Antigravity):** both accounts on zima-orca. Each row shows a 6-px bar of
  what is left, the percent left and the relative time to the next reset
  ("in 3h"). The tooltip on each row shows the exact reset time in local time
  ("Reset 14:40", with date on another day). Data from `agy-usage` every
  5 minutes.
- **Cloudflare:** each account with its top daily metrics against the free caps
  (percent used) and the R2 monthly values. The account header shows the daily
  reset (next 00:00 UTC), the R2 rows show the monthly reset. Data from
  `cf-usage` every 10 minutes.
- **Freebuff:** daily pool in hours (X/Y), sessions and wallet, with reset time.
- **Freepi (free-pi-cli):** credits today, bonus and premium.
- **OpenCode:** free model requests and tokens today (no percent, the daily cap
  is not published).
- **Footer:** refresh time and a Refresh button (key `r` while focused). It
  refreshes all sources.

Colour bands follow what is left: green while at least half remains, yellow
below that, red when almost out. OpenCode is the exception and shows raw counts.

**Narrow window:** below `work.width` 1200 the right column folds to a 48-px
rail. The rail lists every value as a percent (grouped like the full panel). The
tooltip on a rail entry shows the exact reset time. Widen the window to get the
full panel back.

## Installation

```bash
./install.sh                    # all mods
./install.sh hcfind zima-menu   # only selected mods
```

The script uses `$HERDR_APP_HOME` (default `~/.config/herdr-app`) and links each
mod to `$HERDR_APP_HOME/mods/<name>`. Real folders or files at these targets are
first moved to `$HERDR_APP_HOME/.backups/<timestamp>/`. Mods are only linked,
not copied, so repo and configuration stay in sync.

For a full run, `install.sh` removes old mod symlinks of the earlier single mods
and backs up real old folders. Then it checks the installed mods with
`herdr-app check` if `herdr-app` is found (PATH, `~/.local/bin/herdr-app` or
`/Applications/Herdr.app/Contents/MacOS/Herdr`).

## Switching the configuration

The new mod names need these changes in `herdr-zima` (or in the running
`~/.config/herdr-app`):

**Layout (`layouts/zima.json`):**

- `brand`: `"content": { "mod": "sidebar-zima", "props": { "part": "chrome" } }`
- `spaces`: `"content": { "mod": "sidebar-zima", "props": { "part": "spaces" } }`
- `usage-panel`: `"content": { "mod": "sidebar-zima", "props": { "part": "usage", "bare": true } }`
- New 0-px block for the picker key shortcut, for example next to `auto-adopt`:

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

- Remove the `floats` block.
- Keep `tabs`, `auto-adopt` and `"terminal_menu": "zima-menu"`.

**Keys (`keys.json`):**

- `"cmd-o": "zima-menu.picker"` (instead of `mod.open:project-picker`)
- Remove `cmd-g`, `cmd-shift-j` and `cmd-shift-m` (`floats-zima.*`).
- Keep `tabs-zima.split`, `tabs-zima.open-usage` and `mod.open:hcfind` as they
  are.

**Programs (`programs.json`):**

- CodeBuddy icon: `mods/status-zima/codebuddy/codebuddy.svg`
- Cline icon: `mods/status-zima/cline/cline.svg` (program entry `cline`,
  `run: ["cline", "--tui"]`)
- Freebuff and Perch icons stay under `mods/zima-menu/icons/`.

**Run the status bridge installers again after the switch:**

```bash
node ~/.config/herdr-app/mods/status-zima/codebuddy/status.mjs install
node ~/.config/herdr-app/mods/status-zima/freebuff/status.mjs install
node ~/.config/herdr-app/mods/status-zima/cline/status.mjs install
```

Then restart Freebuff, CodeBuddy and Cline. The scripts also update the program
entries with the new icon paths and the Freebuff wrapper with the new watcher
path.

## Dependencies and notes

- **Herdr:** The views need the Herdr app with GPUI-Kit. Many mods also call the
  CLI `hc` (`hcfind`, `sidebar-zima`, `auto-adopt`, `zima-menu`).
- **Usage scripts:** `sidebar-zima` expects the scripts from
  `herdr-zima/scripts/` under `/config/.local/bin/`
  (`agy-usage`, `cf-usage`, `freebuff-usage`, `freepi-usage`, `opencode-usage`).
  Cloudflare credentials live outside the repo in
  `/config/.cloudflare-usage.json`.
- **CodeBuddy status:** `node mods/status-zima/codebuddy/status.mjs install`
  writes the hooks into `~/.codebuddy/settings.json` and registers the program
  in `programs.json`. `doctor` and `uninstall` are also available.
- **Cline status:** `node mods/status-zima/cline/status.mjs install` writes one
  hook script `<Event>.bash` per event into `~/.cline/hooks` (Cline runs every
  file whose name without extension is a hook event; `TaskStart` and
  `TaskStart.sh` from cline-orca-status/pairfob stay untouched) and registers
  the program `cline` in `programs.json`. Events: `TaskStart`/`TaskResume`/
  `UserPromptSubmit` → `working`, `TaskComplete` → `done`, `TaskError` → `done`
  + error, `TaskCancel` → `idle`, `SessionShutdown` → `clear`. `doctor` and
  `uninstall` are also available.
- **Freebuff status:** `node mods/status-zima/freebuff/status.mjs install`
  writes the wrapper `~/.local/bin/freebuff` and registers the program in
  `programs.json`. The watcher follows the Freebuff process also when Freebuff
  switches to another chat folder.
- **Paths:** Some mods are made for this environment (`zima-orca`,
  `/home/andreas/projects/ysamjo`, `/Users/family/Developer`, `/config/...`).
  For another machine, change these paths in the mods.

## Origin

`freebuff-status` comes from
[essence-s/herdr-status-plugins](https://github.com/essence-s/herdr-status-plugins)
(MIT license, see `mods/status-zima/LICENSE`). The local copy has one change in
`freebuff/freebuff-watcher.mjs` so the status keeps running after the Freebuff
process switches chats.

The other mods are my own changes for the Herdr app.
