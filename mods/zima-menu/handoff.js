// Handoff dialog: carry the terminal context into another CLI.
// Opened as an overlay with props { pane?, terminal?, spaceId?, folder?, machine? }.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import {
  run, props, closeOverlay, theme, spaces, panes, terminals,
  hc, exec, notify, setShared, shared,
} from "herdr";

const PXPIPE_PATH_PREFIX = "$HOME/.local/bin:$HOME/.opencode/bin:/opt/homebrew/bin:/usr/local/bin:/config/.npm-global/bin:/config/.local/bin";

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
      // Delivered via hc send after terminal startup
      break;
    case "perch":
      // Start a fresh Perch chat on handoff instead of continuing an unrelated folder chat; delivered via hc send
      argv.push("--new");
      break;
    default:
      break;
  }
  return argv;
}

// A target names a pane or a terminal. Resolve the space it lives in first
// (explicit id, pane's tab, terminal address prefix), then fall back to the
// active space — handing off an agent from another space stays correct.
function addressPrefix(address) {
  const addr = String(address || "");
  return addr.includes("/") ? addr.split("/")[0] : null;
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

export async function executeHandoff({ cliKey, targetPane, targetTerminal, direction = "auto", asTab = false, note = "", spaceId = null, folder = null, machine = null }) {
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

  // Optimalen Split berechnen: Wenn schon 2+ Panes im sichtbaren Tab liegen, immer nach unten splitten, damit nichts gequetscht wird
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

  if (hasContext && (cli.key === "pi" || cli.key === "freebuff" || cli.key === "perch")) {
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

// Native CLI glyphs, the same set Herdr uses in its own menus.
function cliIcon(key, t) {
  if (key === "claude") return svg("icons/claude.svg").size(14).flex_none().text_color(t.muted);
  if (key === "agy") return svg("icons/antigravity.svg").size(14).flex_none().text_color(t.muted);
  if (key === "opencode") return svg("icons/opencode.svg").size(14).flex_none().text_color(t.muted);
  if (key === "pi") return svg("icons/pi.svg").size(14).flex_none().text_color(t.muted);
  if (key === "codebuddy") return svg("mods/zima-menu/icons/codebuddy.svg").size(14).flex_none().text_color(t.muted);
  if (key === "cline") return svg("mods/zima-menu/icons/cline.svg").size(14).flex_none().text_color(t.muted);
  if (key === "freebuff") return svg("mods/zima-menu/icons/freebuff.svg").size(14).flex_none().text_color(t.muted);
  if (key === "perch") return svg("mods/zima-menu/icons/perch.svg").size(14).flex_none().text_color(t.muted);
  return svg("icons/agent.svg").size(14).flex_none().text_color(t.muted);
}

export default class Handoff extends View {
  init(_props, cx) {
    const p = props() ?? {};
    const allPanes = panes();
    const space = (p.spaceId ? spaces().find((s) => s.id === p.spaceId) : null) || spaces().find((s) => s.active);
    const activeTab = space?.tabs?.find((t) => t.active) || space?.tabs?.[0];
    const tabPanes = activeTab ? allPanes.filter((x) => x.tab === activeTab.id) : [];
    const focused = allPanes.find((x) => x.focused && x.tab === activeTab?.id) || allPanes.find((x) => x.focused);
    const target = (p.pane && allPanes.find((x) => x.pane === p.pane)) || focused || tabPanes[0] || allPanes[0] || null;

    this.targetPane = target?.pane || null;
    this.targetTerminal = p.terminal || target?.terminal || null;
    this.on = Object.prototype.hasOwnProperty.call(p, "machine") && p.machine !== undefined
      ? (p.machine || null)
      : (space?.machine ?? null);
    this.clis = getAvailableClis(this.on);
    this.at = 0;
    this.selectedCli = this.clis[0]?.key || "agy";

    const currentTabPanes = target ? allPanes.filter((x) => x.tab === target.tab) : tabPanes;
    this.direction = currentTabPanes.length >= 2 ? "down" : (this.targetPane ? "right" : "tab");
    this.note = "";
    this.busy = false;
    this.input = InputState.new({ placeholder: "Optionale Notiz an die neue CLI (oder leer lassen)…" });
    this.input.on("change", () => {
      this.note = this.input.value();
    });
    this.input.on("submit", (_e, cx) => this.launch(this.selectedCli, cx));
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  launch(cliKey, cx) {
    if (this.busy) return;
    // Double-click guard: a launch already running (or just started) wins.
    const launching = shared("zima.launching");
    if (launching && Date.now() - Number(launching.startedAt || 0) < 1500) return;

    this.selectedCli = cliKey;
    this.busy = true;
    cx.notify();

    const cli = this.clis.find((c) => c.key === cliKey) || this.clis[0];
    setShared("zima.launching", { label: `Starte ${cli?.name || cliKey}…`, startedAt: Date.now(), termCount: terminals().length });
    notify({
      title: `Starte ${cli?.name || cliKey}…`,
      body: "Kontext wird übergeben und Terminal öffnet gleich…",
      level: "info",
      timeout: 4000,
    });

    const p = props() ?? {};
    const allPanes = panes();
    const space = (p.spaceId ? spaces().find((s) => s.id === p.spaceId) : null) || spaces().find((s) => s.active);
    const activeTab = space?.tabs?.find((t) => t.active) || space?.tabs?.[0];
    const tabPanes = activeTab ? allPanes.filter((x) => x.tab === activeTab.id) : [];
    const focused = allPanes.find((x) => x.focused && x.tab === activeTab?.id) || allPanes.find((x) => x.focused);
    const target = (this.targetPane && allPanes.find((x) => x.pane === this.targetPane)) || focused || tabPanes[0] || allPanes[0] || null;

    const paneId = target?.pane || null;
    const termId = this.targetTerminal || target?.terminal || null;
    const isExplicitTab = this.direction === "tab";

    cx.spawn(async (cx) => {
      try {
        await executeHandoff({
          cliKey,
          targetPane: paneId,
          targetTerminal: termId,
          direction: this.direction === "tab" ? "auto" : this.direction,
          asTab: isExplicitTab || !paneId,
          note: this.note,
          spaceId: p.spaceId || space?.id,
          folder: p.folder,
          machine: this.on,
        });
      } finally {
        this.busy = false;
        closeOverlay(p.overlay);
        cx.notify();
      }
    });
  }

  key(e, cx) {
    if (e.key === "escape") {
      closeOverlay(props()?.overlay);
      cx.stop_propagation();
      return;
    }
    if (e.key === "down") {
      this.at = (this.at + 1) % this.clis.length;
      this.selectedCli = this.clis[this.at].key;
      cx.stop_propagation();
      cx.notify();
    } else if (e.key === "up") {
      this.at = (this.at + this.clis.length - 1) % this.clis.length;
      this.selectedCli = this.clis[this.at].key;
      cx.stop_propagation();
      cx.notify();
    } else if (e.key === "enter") {
      this.launch(this.selectedCli, cx);
      cx.stop_propagation();
    }
  }

  render() {
    const t = theme();
    const busyLabel = this.clis.find((c) => c.key === this.selectedCli)?.name || this.selectedCli;

    return v_flex()
      .id("handoff-dialog")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(
        h_flex()
          .items_center()
          .justify_between()
          .child(div().text_size(14.5).font_semibold().child("Weiter in anderer CLI"))
          .child(div().text_size(11).text_color(t.dim).child("Esc")),
      )
      .child(
        div()
          .text_size(11.5)
          .text_color(t.dim)
          .child("Klicke direkt auf eine CLI zum Starten (inkl. Terminalverlauf & Git-Kontext)."),
      )
      .child(
        h_flex()
          .items_center()
          .gap(8)
          .child(div().text_size(12).text_color(t.muted).child("Layout:"))
          .children(
            [
              { id: "down", label: "Split unten" },
              { id: "right", label: "Split rechts" },
              { id: "tab", label: "Neuer Tab" },
            ].map((mode) => {
              const isSel = this.direction === mode.id;
              return h_flex()
                .id(`mode-${mode.id}`)
                .h(26)
                .px(10)
                .rounded(6)
                .border_1()
                .border_color(isSel ? t.accent : t.border)
                .bg(isSel ? t.selected : t.background)
                .text_color(isSel ? t.accent : t.foreground)
                .items_center()
                .cursor_pointer()
                .hover((s) => s.bg(t.hover))
                .on_click((_e, cx) => {
                  this.direction = mode.id;
                  cx.notify();
                })
                .child(div().text_size(11.5).child(mode.label));
            }),
          ),
      )
      .child(
        Input.new(this.input)
          .h(32)
          .px(10)
          .rounded(6)
          .border_1()
          .border_color(t.input)
          .bg(t.background)
          .text_size(12.5),
      )
      .child(
        div()
          .relative()
          .flex_1()
          .min_h(0)
          .child(
            v_flex()
              .id("cli-list")
              .size_full()
              .gap(2)
              .overflow_y_scroll()
              .children(
                this.clis.map((cli, idx) => {
                  const isSel = this.selectedCli === cli.key;
                  const spinning = this.busy && isSel;
                  const paramPreview = cli.args.join(" ");
                  return h_flex()
                    .id(`cli-${cli.key}`)
                    .flex_none()
                    .h(31)
                    .px(8)
                    .gap(9)
                    .rounded(7)
                    .items_center()
                    .cursor_pointer()
                    .text_color(t.foreground)
                    .when(isSel, (el) => el.bg(t.selected))
                    .when(!isSel, (el) => el.hover((s) => s.bg(t.hover)))
                    .when(this.busy && !isSel, (el) => el.opacity(0.45))
                    .on_click((_e, cx) => {
                      this.at = idx;
                      this.launch(cli.key, cx);
                    })
                    .child(
                      spinning
                        ? svg("mods/workspace-chrome/spinner.svg").size(14).flex_none().text_color(t.working).spin(900)
                        : cliIcon(cli.key, t),
                    )
                    .child(div().flex_1().min_w(0).truncate().text_size(12.8).child(cli.name))
                    .child(
                      div()
                        .flex_none()
                        .text_size(11)
                        .text_color(spinning ? t.working : t.dim)
                        .child(spinning ? "Startet…" : paramPreview || "standard"),
                    );
                }),
              ),
          )
          .child(Scrollbar.vertical("cli-list").absolute().inset_0()),
      )
      .child(
        h_flex()
          .pt(6)
          .border_t_1()
          .border_color(t.border)
          .items_center()
          .justify_between()
          .child(
            h_flex()
              .gap(7)
              .items_center()
              .when(this.busy, (el) =>
                el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)),
              )
              .child(
                div()
                  .text_size(11.5)
                  .text_color(this.busy ? t.working : t.dim)
                  .child(this.busy ? `Kontext wird übergeben — ${busyLabel} startet…` : "↑↓ wählen · Enter startet"),
              ),
          )
          .child(
            h_flex()
              .gap(8)
              .child(
                h_flex()
                  .id("btn-cancel")
                  .h(26)
                  .px(10)
                  .rounded(6)
                  .border_1()
                  .border_color(t.border)
                  .items_center()
                  .cursor_pointer()
                  .hover((s) => s.bg(t.hover))
                  .on_click(() => closeOverlay(props()?.overlay))
                  .child(div().text_size(11.5).child("Abbrechen")),
              )
              .child(
                h_flex()
                  .id("btn-start")
                  .h(26)
                  .px(12)
                  .rounded(6)
                  .bg(t.accent)
                  .text_color(t.background)
                  .items_center()
                  .cursor_pointer()
                  .font_semibold()
                  .hover((s) => s.opacity(0.9))
                  .on_click((_e, cx) => this.launch(this.selectedCli, cx))
                  .child(div().text_size(11.5).child("Starten")),
              ),
          ),
      );
  }
}
