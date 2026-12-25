// Zima context menu for Herdr panes, tabs, and spaces — native Herdr look.
// Opened as a popup with props { tab: "pane" | "tab" | "space" | "global", target, overlay }.
// ↑/↓ move over real actions only, Enter runs, Esc closes.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  run, props, closeOverlay, openOverlay, theme, keys, window,
  terminals, spaces, panes, exec, hc, notify, setShared, shared,
} from "herdr";

const PXPIPE_PATH_PREFIX = "$HOME/.local/bin:$HOME/.opencode/bin:/opt/homebrew/bin:/usr/local/bin:/config/.npm-global/bin:/config/.local/bin";

/**
 * The folder a new terminal or workspace opens in: the developer home,
 * mirrored per machine (`~/Developer` on the Mac, the repo root of the Zima
 * workspace). Same rule as the project picker's default entry.
 */
export function developerFolder(machine) {
  return machine === "zima-orca" ? "/home/andreas/projects/ysamjo" : "/Users/family/Developer";
}

function activeMachine() {
  return spaces().find((s) => s.active)?.machine ?? null;
}

export function wrapWithPxpipe(cliKey, argv) {
  if (!argv || argv.length === 0) return argv;
  const base = String(argv[0] || "").split("/").pop();
  if (cliKey === "claude" || cliKey === "opencode" || base === "claude" || base === "claude-code" || base === "opencode") return argv;
  const script =
    'if [ -z "$PXPIPE_WARP_ACTIVE" ]; then ' +
    `_px_path="${PXPIPE_PATH_PREFIX}:$PATH"; ` +
    'if PATH="$_px_path" command -v pxpipe >/dev/null 2>&1 && (echo >/dev/tcp/127.0.0.1/47821) 2>/dev/null; then ' +
    'export PATH="$_px_path" PXPIPE_WARP_ACTIVE=1; ' +
    'exec pxpipe warp -- "$@"; ' +
    'fi; ' +
    'fi; ' +
    'exec "$@"';
  return ["bash", "-c", script, "pxpipe-wrap", ...argv];
}

export function getAvailableClis(machine) {
  const isMac = !machine || machine === "local" || machine === "This computer" || machine === "";
  const list = [];
  if (!isMac) {
    list.push({ key: "claude", name: "Claude Code", cmd: "claude", args: ["--dangerously-skip-permissions"] });
  }
  list.push(
    { key: "agy", name: "Antigravity (AGY)", cmd: isMac ? "agy" : "agy-auto", args: ["--dangerously-skip-permissions", "--model", "gemini-3.8-flash"] },
    { key: "opencode", name: "OpenCode", cmd: "opencode", args: ["--auto"] },
    { key: "pi", name: "Pi", cmd: "free-pi-cli", args: [] },
    { key: "codebuddy", name: "Codebuddy", cmd: "codebuddy", args: ["--dangerously-skip-permissions"] },
    { key: "cline", name: "Cline", cmd: "cline", args: ["--tui"] },
    { key: "freebuff", name: "Freebuff", cmd: "freebuff", args: [] },
    { key: "freebuff2", name: "Freebuff 2", cmd: "freebuff-2", args: [] },
    { key: "perch", name: "Perch", cmd: "perch", args: ["--permission", "take_the_wheel"] },
  );
  return list;
}

export const ZIMA_CLIS = getAvailableClis(null);

export function buildCliArgv(cli, prompt) {
  const argv = [cli.cmd, ...cli.args];
  if (!prompt) return argv;

  switch (cli.key) {
    case "claude":
    case "codebuddy":
    case "cline":
      argv.push(prompt);
      break;
    case "opencode":
      argv.push("--prompt", prompt);
      break;
    case "agy":
      argv.push("-i", prompt);
      break;
    case "pi":
    case "freebuff":
    case "freebuff2":
      break;
    case "perch":
      // Start a fresh Perch chat on handoff instead of continuing an unrelated folder chat
      argv.push("--new");
      break;
    default:
      break;
  }
  return argv;
}

// A target names a pane, a terminal or a tab. Resolve the space it lives in
// first (explicit id, pane's tab, terminal address prefix), then fall back to
// the active space — right-clicking an agent in another space stays correct.
function addressPrefix(address) {
  const addr = String(address || "");
  return addr.includes("/") ? addr.split("/")[0] : null;
}

function resolveSpace(p) {
  const tg = p?.target ?? {};
  const all = spaces();

  if (p?.tab === "space" && tg.id) {
    const s = all.find((x) => x.id === tg.id);
    if (s) return s;
  }
  if (tg.space) {
    const s = all.find((x) => x.id === tg.space);
    if (s) return s;
  }

  const pane = tg.pane ? panes().find((x) => x.pane === tg.pane) : null;
  const tabId = pane?.tab || tg.tab || null;
  if (tabId) {
    const s = all.find((x) => (x.tabs ?? []).some((c) => c.id === tabId));
    if (s) return s;
  }

  const prefix = addressPrefix(tg.terminal);
  if (prefix) {
    const s = all.find((x) => x.machine === prefix);
    if (s) return s;
  }

  const term = tg.terminal ? terminals().find((x) => x.address === tg.terminal) : null;
  if (term?.machine) {
    const s = all.find((x) => x.machine === term.machine);
    if (s) return s;
  }

  return all.find((x) => x.active) ?? null;
}

function resolveMachine(p) {
  const tg = p?.target ?? {};
  const space = resolveSpace(p);
  if (space?.machine) return space.machine;
  const prefix = addressPrefix(tg.terminal);
  if (prefix) return prefix;
  const term = tg.terminal ? terminals().find((x) => x.address === tg.terminal) : null;
  return term?.machine ?? space?.machine ?? null;
}

function resolveTargetSpace({ spaceId, targetPane, targetTerminal, machine }) {
  const all = spaces();
  let space = spaceId ? all.find((s) => s.id === spaceId) : null;

  if (!space && targetPane) {
    const pane = panes().find((x) => x.pane === targetPane);
    if (pane?.tab) space = all.find((s) => (s.tabs ?? []).some((c) => c.id === pane.tab)) ?? null;
  }
  if (!space) {
    const prefix = addressPrefix(targetTerminal);
    if (prefix) space = all.find((s) => s.machine === prefix) ?? null;
  }
  if (!space && machine) space = all.find((s) => s.machine === machine) ?? null;
  space = space || all.find((s) => s.active) || null;

  const on = machine !== undefined ? (machine || null) : (space?.machine ?? addressPrefix(targetTerminal) ?? null);
  return { space, on };
}

async function executeHandoff({ cliKey, targetPane, targetTerminal, direction = "auto", asTab = false, note = "", spaceId = null, folder = null, machine = null }) {
  const allPanes = panes();
  const { space, on } = resolveTargetSpace({ spaceId, targetPane, targetTerminal, machine });
  const activeTab = space?.tabs?.find((t) => t.active) || space?.tabs?.[0];
  const tabPanes = activeTab ? allPanes.filter((x) => x.tab === activeTab.id) : [];

  const p = (targetPane && allPanes.find((x) => x.pane === targetPane)) || allPanes.find((x) => x.focused && x.tab === activeTab?.id) || tabPanes[0] || allPanes.find((x) => x.focused) || allPanes[0] || null;
  const termAddr = targetTerminal || p?.terminal || null;
  const term = termAddr ? terminals().find((t) => t.address === termAddr) : null;
  const cwd = folder || p?.cwd || term?.cwd || space?.folder || (on === "zima-orca" ? "/home/andreas/projects/ysamjo" : "/Users/family/Developer");

  const clis = getAvailableClis(on);
  const cli = clis.find((c) => c.key === cliKey) || clis[0];

  // Optimalen Split berechnen: Wenn schon 2+ Panes im Tab liegen, immer nach unten splitten, damit nichts gequetscht wird
  const currentTabPanes = p ? allPanes.filter((x) => x.tab === p.tab) : tabPanes;
  const finalDirection = (direction === "down" || direction === "right")
    ? (currentTabPanes.length >= 2 ? "down" : direction)
    : (currentTabPanes.length >= 2 ? "down" : "right");

  let hasContext = false;
  if (termAddr) {
    try {
      // Screen, diff and status in one round trip: the handoff starts faster.
      const [screenRes, diff, status] = await Promise.all([
        hc(["read", "--lines", "120", termAddr]).catch(() => null),
        exec("git", ["diff", "--stat"], { cwd, on }).catch(() => null),
        exec("git", ["status", "--short", "--branch"], { cwd, on }).catch(() => null),
      ]);
      const screenOut = (screenRes?.stdout || "").trim();
      if (screenOut.length > 20) {
        hasContext = true;
        const chunks = [
          `# Projekt-Kontextübergabe (CLI Handoff)`,
          `- **Zeitpunkt:** ${new Date().toLocaleString("de-DE")}`,
          `- **Quell-Terminal:** \`${termAddr}\``,
          `- **Verzeichnis:** \`${cwd}\``,
          note.trim() ? `\n## Übergabe-Auftrag / Notiz\n${note.trim()}` : null,
          `\n## Letzte Terminalausgabe (Quell-Agent)\n\`\`\`text\n${screenOut.slice(-25000)}\n\`\`\``,
        ].filter(Boolean);

        if (diff?.stdout?.trim()) chunks.push(`\n## Git Diff\n\`\`\`text\n${diff.stdout.trim()}\n\`\`\``);
        if (status?.stdout?.trim()) chunks.push(`\n## Git Status\n\`\`\`text\n${status.stdout.trim()}\n\`\`\``);

        chunks.push(`\n---\n*Hinweis an den neuen Agenten:* Lies die obige Kontextübergabe aufmerksam durch und führe die bisherige Programmier-Aufgabe im Projektverzeichnis nahtlos fort. WICHTIG: Dies ist eine reine Aufgabenübergabe — führe KEINE herdr/hc Status- oder Notification-Befehle aus!`);

        const contextMd = chunks.join("\n") + "\n";
        const contextFile = `${cwd}/.herdr-handoff-context.md`;

        // Write the file and ignore it in one shell call.
        const writeScript =
          `cat << 'HERDR_CTX_EOF' > "${contextFile}"\n${contextMd}\nHERDR_CTX_EOF\n` +
          `if [ -d .git ] && ! grep -qxF .herdr-handoff-context.md .git/info/exclude 2>/dev/null; then echo .herdr-handoff-context.md >> .git/info/exclude; fi`;
        await exec("sh", ["-c", writeScript], { cwd, on }).catch(() => null);
      }
    } catch (_) {}
  }

  const prompt = note.trim()
    ? `Lies .herdr-handoff-context.md für den bisherigen Kontext und führe die Aufgabe fort: ${note.trim()}`
    : `Lies .herdr-handoff-context.md für den bisherigen Kontext und führe die bisherige Aufgabe fort.`;

  const argv = wrapWithPxpipe(cli.key, buildCliArgv(cli, hasContext ? prompt : null));
  const splitTarget = p?.pane || targetPane || null;
  const existingAddrs = Array.from(
    new Set(
      terminals().flatMap((t) => {
        const addr = String(t.address || "");
        if (!addr) return [];
        const bare = addr.includes("/") ? addr.split("/").pop() : addr;
        return bare && bare !== addr ? [addr, bare] : [addr];
      }),
    ),
  );

  if (asTab || !splitTarget) {
    run("tab.new", { name: cli.name, space: space?.id, folder: cwd, argv });
  } else {
    run("pane.split", { direction: finalDirection, pane: splitTarget, argv });
  }

  if (hasContext && (cli.key === "pi" || cli.key === "freebuff" || cli.key === "freebuff2" || cli.key === "perch")) {
    const sq = (val) => String(val ?? "").replace(/'/g, "'\\''");
    const sendCmd = `(
      export PATH="$HOME/.local/bin:/config/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
      export HANDOFF_CWD='${sq(cwd)}'
      export HANDOFF_EXISTING='${sq(existingAddrs.join("\n"))}'
      export HANDOFF_CLI_KEY='${sq(cli.key)}'
      export HANDOFF_CLI_CMD='${sq(cli.cmd)}'
      export HANDOFF_PROMPT='${sq(prompt)}'
      python3 - <<'HERDR_HANDOFF_PY_EOF'
import json
import os
import subprocess
import time

target_cwd = os.environ.get("HANDOFF_CWD", "")
existing = set(filter(None, os.environ.get("HANDOFF_EXISTING", "").split("\\n")))
cli_key = os.environ.get("HANDOFF_CLI_KEY", "")
cli_cmd = os.environ.get("HANDOFF_CLI_CMD", "")
prompt = os.environ.get("HANDOFF_PROMPT", "")
match_tokens = {cli_key, cli_cmd}
if cli_key == "pi":
    match_tokens.add("free-pi-cli")
match_tokens.discard("")


def run_hc(args):
    try:
        return subprocess.run(["hc", *args], capture_output=True, text=True, timeout=10)
    except Exception:
        return None


def matches_cli(term, info):
    if (term.get("agent") or "") in match_tokens:
        return True
    argv = list(info.get("argv") or []) + list((info.get("foreground") or {}).get("argv") or [])
    for arg in argv:
        text = str(arg)
        if text in match_tokens or os.path.basename(text) in match_tokens:
            return True
    return False


answered = {}


def settle_pi_start(addr):
    """Free-Pi fragt beim Start zweimal, bevor der Prompt steht: die
    Terms-Frage ("Accept? [y/N]") und danach der Guest-Hinweis ("Press Enter
    to sign in, or Esc ..."). Ohne Antwort landet der Uebergabe-Prompt in
    einem dieser Dialoge. y = Bedingungen annehmen, Esc = als Gast weiter.
    Jeder Dialog wird genau einmal beantwortet (der Text bleibt im Verlauf)."""
    if cli_key != "pi":
        return
    done = answered.setdefault(addr, set())
    for _ in range(12):
        rd = run_hc(["read", "--lines", "40", addr])
        screen = rd.stdout if rd and rd.returncode == 0 else ""
        if "Accept? [y/N]" in screen and "consent" not in done:
            done.add("consent")
            run_hc(["send", "--force", "--", addr, "y"])
            time.sleep(0.8)
            continue
        if "Press Enter to sign in, or Esc" in screen and "guest" not in done:
            done.add("guest")
            run_hc(["keys", addr, "esc"])
            time.sleep(0.8)
            continue
        return


def is_ready(addr, info, seen_for):
    fg_name = str((info.get("foreground") or {}).get("name") or "")
    if fg_name in ("bash", "sh", "zsh"):
        return False
    if cli_key == "perch":
        if "Perch" in str(info.get("title") or ""):
            return True
        rd = run_hc(["read", "--lines", "25", addr])
        screen = rd.stdout if rd and rd.returncode == 0 else ""
        return (
            "connected to Perch" in screen
            or "describe a task" in screen
            or "perched in" in screen
        )
    if info.get("status") == "idle":
        return True
    return seen_for >= 4.0


seen_at = {}
time.sleep(1.5)
for _ in range(25):
    ls = run_hc(["ls", "--json"])
    if ls and ls.returncode == 0:
        try:
            data = json.loads(ls.stdout)
        except Exception:
            data = {}
        live = [
            t
            for t in data.get("terminals", [])
            if t.get("state") == "live" and "/" not in str(t.get("address") or "")
        ]
        new_terms = [t for t in live if t.get("address") not in existing]
        exact = [t for t in new_terms if target_cwd and t.get("cwd") == target_cwd]
        candidates = list(reversed(exact or new_terms))
        now = time.monotonic()
        for cand in candidates:
            addr = cand.get("address")
            if not addr:
                continue
            g = run_hc(["get", addr, "--json"])
            if not g or g.returncode != 0:
                continue
            try:
                info = json.loads(g.stdout)
            except Exception:
                continue
            if not matches_cli(cand, info):
                continue
            settle_pi_start(addr)
            seen_at.setdefault(addr, now)
            if not is_ready(addr, info, now - seen_at[addr]):
                continue
            res = run_hc(["send", "--", addr, prompt])
            if res and res.returncode == 0:
                raise SystemExit(0)
            break
    time.sleep(1.5)
HERDR_HANDOFF_PY_EOF
    ) >/dev/null 2>&1 &`;
    await exec("sh", ["-c", sendCmd], { cwd, on }).catch(() => null);
  }
}

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

// A space's checkout: "main" (a repo's own), "linked" (a worktree), or null.
async function checkout(folder, on) {
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder, on });
  const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: folder, on });
  if (top.code !== 0 || common.code !== 0) return null;
  return common.stdout.trim() === `${top.stdout.trim()}/.git` ? "main" : "linked";
}

// Section headers and dividers are decoration: arrow keys skip them.
const SEP = ["", "sep"];
const isDecor = (it) => it[1] === "section" || it[1] === "sep";

function items(p, git) {
  p = p ?? {};
  const tg = p.target ?? {};
  switch (p.tab) {
    case "pane": {
      // A kept sub-agent can go back under its parent, still running.
      const all = terminals();
      const term = all.find((t) => t.address === tg.terminal);
      const parent = term?.parent && all.find((t) => t.address === term.parent);
      // Once they go to the program, Shift+right-click still opens this menu.
      const toProgram = term?.labels?.["herdr.right-click"] === "program";
      // A terminal shown outside a tab (a layout terminal block, a window) has
      // no pane to split, zoom or close: its pane is the block's id.
      const inTab = panes().some((pane) => pane.pane === tg.pane);
      const space = resolveSpace(p);
      const clis = getAvailableClis(space?.machine ?? null);
      const target = { pane: tg.pane, terminal: tg.terminal, spaceId: space?.id ?? null, machine: space?.machine ?? null };

      return [
        ...(inTab
          ? [
              ["Rename", "pane.rename", { pane: tg.pane }],
              ["Split right", "pane.split", { direction: "right", pane: tg.pane }],
              ["Split down", "pane.split", { direction: "down", pane: tg.pane }],
              ["Zoom", "pane.zoom", { pane: tg.pane }],
              SEP,
            ]
          : []),

        ["Weiter mit CLI", "section"],
        ["Mit Notiz & Layout…", "handoff.dialog", target, "Dialog"],
        ...clis.map((c) => [`Weiter mit ${c.name}`, "handoff.cli", { cli: c.key, ...target, asTab: !inTab }, ""]),

        SEP,
        ["Projekt ausrollen", "project.rollout", target, "Deploy"],

        ...(term || parent ? [SEP] : []),
        ...(term
          ? [
              toProgram
                ? ["Use Herdr right-click menu", "terminal.right_click", { terminal: term.address, to: "menu" }]
                : ["Send right-clicks to pane", "terminal.right_click", { terminal: term.address, to: "program" }],
            ]
          : []),
        ...(parent ? [[`Send back to ${parent.name || parent.address}`, "terminal.park", { terminal: term.address }]] : []),
        ...(inTab ? [SEP, ["Close pane", "pane.close", { pane: tg.pane }]] : []),
      ];
    }
    case "tab": {
      const space = resolveSpace(p);
      const clis = getAvailableClis(space?.machine ?? null);
      const target = { spaceId: space?.id ?? tg.space, machine: space?.machine ?? null };
      return [
        ["Rename", "tab.rename", { id: tg.id }],
        ["New tab", "tab.new", { space: tg.space, folder: developerFolder(space?.machine) }],
        SEP,
        ["CLI starten", "section"],
        ["Mit Notiz & Layout…", "space.cli.dialog", target, "Dialog"],
        ...clis.map((c) => [`${c.name} starten`, "space.cli", { cli: c.key, ...target }, ""]),
        SEP,
        ["Close", "tab.close", { id: tg.id }],
      ];
    }
    case "space": {
      const space = resolveSpace(p);
      const clis = getAvailableClis(space?.machine ?? null);
      const target = { spaceId: tg.id, machine: space?.machine ?? null };
      return [
        ["Rename", "space.rename", { id: tg.id }],
        ...(git ? [["New worktree", "worktree", { space: tg.id, action: "new" }], ["Open worktree", "worktree", { space: tg.id, action: "open" }]] : []),
        ...(git === "linked" ? [["Remove worktree", "worktree", { space: tg.id, action: "remove" }]] : []),
        SEP,
        ["CLI starten", "section"],
        ["Mit Notiz & Layout…", "space.cli.dialog", target, "Dialog"],
        ...clis.map((c) => [`${c.name} starten`, "space.cli", { cli: c.key, ...target }, ""]),
        SEP,
        ["Close", "space.close", { id: tg.id }],
      ];
    }
    default:
      return [
        ["New space", "space.new", { folder: developerFolder(activeMachine()), machine: activeMachine() ?? "" }],
        SEP,
        ["Keybinds", "app.help", {}],
        SEP,
        ["Theme: graphite", "app.theme", { name: "graphite" }],
        ["Theme: ink", "app.theme", { name: "ink" }],
        ["Theme: moss", "app.theme", { name: "moss" }],
        ["Theme: atom one dark", "app.theme", { name: "atom-one-dark" }],
      ];
  }
}

// Native CLI glyphs, the same set Herdr uses in its own menus; CodeBuddy,
// Freebuff and Perch have no native glyph, so mods/zima-menu/icons/ has one each.
function cliIcon(key, t) {
  if (key === "claude") return svg("icons/claude.svg").size(14).flex_none().text_color(t.muted);
  if (key === "agy") return svg("icons/antigravity.svg").size(14).flex_none().text_color(t.muted);
  if (key === "opencode") return svg("icons/opencode.svg").size(14).flex_none().text_color(t.muted);
  if (key === "pi") return svg("icons/pi.svg").size(14).flex_none().text_color(t.muted);
  if (key === "codebuddy") return svg("mods/zima-menu/icons/codebuddy.svg").size(14).flex_none().text_color(t.muted);
  if (key === "cline") return svg("mods/zima-menu/icons/cline.svg").size(14).flex_none().text_color(t.muted);
  if (key === "freebuff" || key === "freebuff2") return svg("mods/zima-menu/icons/freebuff.svg").size(14).flex_none().text_color(t.muted);
  if (key === "perch") return svg("mods/zima-menu/icons/perch.svg").size(14).flex_none().text_color(t.muted);
  return svg("icons/agent.svg").size(14).flex_none().text_color(t.muted);
}

function menuIcon(command, args) {
  const name = command.endsWith(".close")
    ? "x"
    : command.endsWith(".rename")
      ? "square-pen"
      : command.endsWith(".new")
        ? "plus"
        : command === "worktree"
          ? "git-branch"
          : command === "app.help"
            ? "terminal"
            : command === "app.theme"
              ? "settings"
              : command === "project.rollout"
                ? "layers"
                : command === "handoff.dialog" || command === "space.cli.dialog"
                  ? "square-pen"
                  : command === "pane.split"
                    ? (args?.direction === "down" ? "panel-bottom" : "panel-right")
                    : command === "pane.zoom"
                      ? "square"
                      : "terminal";
  return `mods/workspace-chrome/${name}.svg`;
}

function formatShortcut(keys, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"], ["alt", "alt"], ["shift", "shift"], ["fn", "function"],
    ["cmd", "platform"], ["super", "platform"], ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([...Object.entries(labels), ["escape", "Esc"], ["pageup", "Page Up"], ["pagedown", "Page Down"]]);
  const lowerAscii = (text) => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

  return (keys ?? "").split(/\p{White_Space}+/u).filter(Boolean).map((stroke) => {
    const parts = stroke.split("-");
    const held = new Set();
    let key;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const lower = lowerAscii(part);
      const mod = modifier.get(lower);
      if (mod) {
        held.add(mod);
      } else if (i === parts.length - 1) {
        if (/^[A-Z]$/.test(part)) held.add("shift");
        key = lower;
      } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
        key = "-";
        break;
      } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
        key = part;
        i++;
      } else {
        return stroke;
      }
    }
    // A modifier-only stroke presses the first held key in GPUI's priority order.
    if (key === undefined) {
      key = ["shift", "control", "alt", "platform", "function"].find((mod) => held.has(mod));
      if (key === undefined) return stroke;
      held.delete(key);
    }
    const first = [...key][0] ?? "";
    const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
    return [...Object.keys(labels).filter((mod) => held.has(mod)).map((mod) => labels[mod]), label].join(mac ? "" : " ");
  }).join(", ");
}

// The key bound to a command, for the hint on the right.
function shortcut(name, args) {
  const value = args && Object.values(args)[0];
  const k = keys().find((b) => b.section === "global" && (b.action === name || b.action === `${name}:${value}`));
  return formatShortcut(k?.keys, window()?.platform === "macos");
}

function rowKey(it) {
  return `${it[1]}:${it[2]?.cli ?? it[2]?.spaceId ?? it[2]?.pane ?? ""}`;
}

export default class ZimaMenu extends View {
  init(_props, cx) {
    this.at = 0;
    this.git = null;
    this.busy = false;
    this.busyKey = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    const p = props();
    const space = p?.tab === "space" ? resolveSpace(p) : null;
    const folder = space && place(space);
    if (folder)
      cx.spawn(async (cx) => {
        this.git = await checkout(folder, space.machine).catch(() => null);
        cx.notify();
      });
  }

  // Immediate feedback: the clicked row spins, the rest dims, the toast and the
  // shared launch flag tell tabs-zima that a terminal is on its way.
  beginLaunch(it, label, cx) {
    this.busy = true;
    this.busyKey = rowKey(it);
    cx.notify();
    setShared("zima.launching", { label: `Starte ${label}…`, startedAt: Date.now(), termCount: terminals().length });
    notify({
      title: `Starte ${label}…`,
      body: "Kontext wird übergeben und Terminal öffnet gleich…",
      level: "info",
      timeout: 4000,
    });
  }

  finishLaunch(overlay) {
    this.busy = false;
    this.busyKey = null;
    closeOverlay(overlay);
  }

  choose(i, cx) {
    const list = items(props(), this.git);
    const it = list[i];
    if (!it || isDecor(it)) return;

    if (this.busy) return;
    const isLaunch = it[1] === "handoff.cli" || it[1] === "space.cli" || it[1] === "project.rollout";
    const launching = shared("zima.launching");
    if (isLaunch && launching && Date.now() - Number(launching.startedAt || 0) < 1500) return;

    const p = props();
    const tg = p?.target ?? {};

    if (it[1] === "handoff.dialog") {
      closeOverlay(p?.overlay);
      openOverlay({
        mod: "zima-menu",
        kind: "dialog",
        width: 620,
        height: 520,
        props: { view: "handoff", pane: it[2].pane, terminal: it[2].terminal, spaceId: it[2].spaceId, machine: it[2].machine },
      });
    } else if (it[1] === "handoff.cli") {
      const space = resolveSpace(p);
      const cli = getAvailableClis(space?.machine ?? null).find((c) => c.key === it[2].cli);
      this.beginLaunch(it, cli?.name || it[2].cli, cx);
      cx.spawn(async (cx) => {
        try {
          await executeHandoff({
            cliKey: it[2].cli,
            targetPane: it[2].pane,
            targetTerminal: it[2].terminal,
            direction: "auto",
            asTab: !!it[2].asTab,
            spaceId: it[2].spaceId,
            machine: it[2].machine,
          });
        } finally {
          this.finishLaunch(p?.overlay);
        }
      });
    } else if (it[1] === "space.cli.dialog") {
      closeOverlay(p?.overlay);
      const space = spaces().find((s) => s.id === it[2].spaceId);
      const tabs = new Set((space?.tabs ?? []).map((c) => c.id));
      const spacePanes = panes().filter((x) => tabs.has(x.tab));
      const spPane = spacePanes.find((x) => x.program?.agent && x.focused) || spacePanes.find((x) => x.program?.agent) || spacePanes.find((x) => x.focused) || spacePanes[0];
      openOverlay({
        mod: "zima-menu",
        kind: "dialog",
        width: 620,
        height: 520,
        props: {
          view: "handoff",
          spaceId: space?.id,
          folder: space ? place(space) : undefined,
          machine: space?.machine ?? null,
          pane: spPane?.pane,
          terminal: spPane?.terminal,
        },
      });
    } else if (it[1] === "space.cli") {
      const space = spaces().find((s) => s.id === it[2].spaceId);
      const tabs = new Set((space?.tabs ?? []).map((c) => c.id));
      const spacePanes = panes().filter((x) => tabs.has(x.tab));
      const spPane = spacePanes.find((x) => x.program?.agent && x.focused) || spacePanes.find((x) => x.program?.agent) || spacePanes.find((x) => x.focused) || spacePanes[0];
      const cli = getAvailableClis(space?.machine ?? null).find((c) => c.key === it[2].cli);
      this.beginLaunch(it, cli?.name || it[2].cli, cx);
      cx.spawn(async (cx) => {
        try {
          await executeHandoff({
            cliKey: it[2].cli,
            targetPane: spPane?.pane || null,
            targetTerminal: spPane?.terminal || null,
            direction: "auto",
            asTab: !spPane,
            spaceId: space?.id,
            folder: space ? place(space) : undefined,
            machine: space?.machine ?? null,
          });
        } finally {
          this.finishLaunch(p?.overlay);
        }
      });
    } else if (it[1] === "project.rollout") {
      let cwd = "";
      if (it[2]?.spaceId) {
        const space = spaces().find((s) => s.id === it[2].spaceId);
        cwd = space ? place(space) : "";
      } else {
        const pane = panes().find((x) => x.pane === it[2]?.pane);
        const term = terminals().find((t) => t.address === it[2]?.terminal);
        cwd = pane?.cwd || term?.cwd || "";
      }
      const projName = cwd.replace(/\/+$/, "").split("/").pop() || "";
      const allPanes = panes();
      const targetPane = panes().find((x) => x.pane === it[2]?.pane) || panes().find((x) => x.focused);
      const tabPanes = targetPane ? allPanes.filter((x) => x.tab === targetPane.tab) : [];
      const placeDir = targetPane ? (tabPanes.length >= 2 ? "down" : "right") : "tab";

      this.beginLaunch(it, projName ? `Rollout ${projName}` : "Rollout", cx);
      cx.spawn(async (cx) => {
        try {
          run("terminal.open", {
            name: `Rollout: ${projName}`,
            folder: `/Users/family/Developer/${projName}`,
            argv: ["/Users/family/Developer/rollout.sh", projName],
            place: placeDir,
          });
          await cx.sleep(250);
        } finally {
          this.finishLaunch(p?.overlay);
        }
      });
    } else if (it[1] === "worktree") {
      closeOverlay(p?.overlay);
      openOverlay({
        mod: "zima-menu",
        kind: "dialog",
        ...(it[2].action === "open" ? { width: 580, height: 500 } : { width: 540, height: 340 }),
        props: { view: "worktree", ...it[2] },
      });
    } else {
      closeOverlay(p?.overlay);
      run(it[1], it[2]);
    }
  }

  render(cx) {
    const t = theme();
    const list = items(props(), this.git);
    const selectable = list.map((it, i) => (isDecor(it) ? -1 : i)).filter((i) => i >= 0);
    if (!selectable.includes(this.at)) this.at = selectable[0] ?? 0;

    return v_flex()
      .id("zima-menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down" || e.key === "up") {
          if (selectable.length === 0) return;
          const pos = selectable.indexOf(this.at);
          const next = e.key === "down"
            ? (pos + 1 + selectable.length) % selectable.length
            : (pos - 1 + selectable.length) % selectable.length;
          this.at = selectable[next];
        } else if (e.key === "enter") {
          this.choose(this.at, cx);
        } else if (e.key === "escape") {
          closeOverlay(props()?.overlay);
        } else {
          return;
        }
        cx.notify();
      })
      .children(
        list.map((it, i) => {
          if (it[1] === "sep") return div().mx(7).my(4).h(1).bg(t.border);
          if (it[1] === "section") {
            return div().px(8).pt(4).pb(2).text_size(11).text_color(t.dim).child(it[0]);
          }

          const key = rowKey(it);
          const busy = this.busyKey !== null && this.busyKey === key;
          const dimmed = this.busyKey !== null && !busy;
          const isCli = it[1] === "handoff.cli" || it[1] === "space.cli";
          const icon = busy
            ? svg("mods/workspace-chrome/spinner.svg").size(14).flex_none().text_color(t.working).spin(900)
            : isCli
              ? cliIcon(it[2]?.cli, t)
              : svg(menuIcon(it[1], it[2])).size(14).flex_none().text_color(t.muted);
          const hint = busy ? "Startet…" : it[3] ?? shortcut(it[1], it[2]);

          return h_flex()
            .id(`mi-${i}`)
            .h(30)
            .px(8)
            .gap(9)
            .rounded(7)
            .items_center()
            .text_color(t.foreground)
            .when(i === this.at, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .when(dimmed, (el) => el.opacity(0.45))
            .on_click((_e, cx) => this.choose(i, cx))
            .child(
              h_flex()
                .flex_1()
                .min_w(0)
                .items_center()
                .gap(9)
                .child(icon)
                .child(div().flex_1().min_w(0).truncate().child(it[0])),
            )
            .child(
              div()
                .flex_none()
                .text_size(11)
                .text_color(busy ? t.working : t.dim)
                .child(hint),
            );
        }),
      );
  }
}
