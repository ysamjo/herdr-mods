import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, spaces, panes, knownAgents, run, openOverlay, closeOverlay, props, window, keys, shared, setShared, exec, notify, terminals } from "herdr";

const PXPIPE_PATH_PREFIX = "$HOME/.local/bin:$HOME/.opencode/bin:/opt/homebrew/bin:/usr/local/bin:/config/.npm-global/bin:/config/.local/bin";
const PXPIPE_CODEX_ROUTES = " --route 'api.openai.com/v1/*=http://127.0.0.1:47821' --route 'chatgpt.com/backend-api/codex/*=http://127.0.0.1:47821'";

/**
 * The folder a new terminal or workspace opens in: the developer home,
 * mirrored per machine (`~/Developer` on the Mac, the repo root of the Zima
 * workspace). Same rule as the project picker's default entry.
 */
export function developerFolder(machine) {
  return machine === "zima-orca" ? "/home/andreas/projects/ysamjo" : "/Users/family/Developer";
}

export function wrapWithPxpipe(cliKey, argv) {
  if (!argv || argv.length === 0) return argv;
  const base = String(argv[0] || "").split("/").pop();
  if (cliKey === "claude" || cliKey === "opencode" || base === "claude" || base === "claude-code" || base === "opencode") return argv;
  const routes = cliKey === "codex" ? PXPIPE_CODEX_ROUTES : "";
  const script =
    'if [ -z "$PXPIPE_WARP_ACTIVE" ]; then ' +
    `_px_path="${PXPIPE_PATH_PREFIX}:$PATH"; ` +
    'if PATH="$_px_path" command -v pxpipe >/dev/null 2>&1 && (echo >/dev/tcp/127.0.0.1/47821) 2>/dev/null; then ' +
    'export PATH="$_px_path" PXPIPE_WARP_ACTIVE=1; ' +
    `exec pxpipe warp${routes} -- "$@"; ` +
    'fi; ' +
    'fi; ' +
    'exec "$@"';
  return ["bash", "-c", script, "pxpipe-wrap", ...argv];
}

// The last agents each machine reported, shown at once while knownAgents() checks again.
const KNOWN = "new-menu.agents";

// CLIs missing a native Herdr glyph: one glyph each instead of the robot.
const OWN_ICONS = {
  codebuddy: "mods/zima-menu/icons/codebuddy.svg",
  freebuff: "mods/zima-menu/icons/freebuff.svg",
  freebuff2: "mods/zima-menu/icons/freebuff.svg",
  perch: "mods/zima-menu/icons/perch.svg",
};

function agentIcon(a, t) {
  const own = OWN_ICONS[a.key];
  if (own) return svg(own).size(14).flex_none().text_color(t.muted);
  return svg(a.icon).size(14).flex_none().text_color(t.muted);
}

function shortcut(name) {
  const all = keys();
  const k = all.find(b => b.section === "layout:zima" && b.action === name)
    ?? all.find(b => b.section === "global" && b.action === name);
  if (!k?.keys.trim()) return "";
  const mac = window()?.platform === "macos";
  const names = mac ? { ctrl: "⌃", alt: "⌥", shift: "⇧", cmd: "⌘", fn: "fn" } : { ctrl: "Ctrl", alt: "Alt", shift: "Shift", cmd: "Super", fn: "Fn" };
  const alias = { secondary: mac ? "cmd" : "ctrl", super: "cmd", win: "cmd" };
  return k.keys.trim().split(/\s+/).map(stroke => {
    const parts = stroke.split("-");
    let key = parts.pop();
    if (key === "") { key = "-"; parts.pop(); }
    const held = new Set(parts.map(m => alias[m.toLowerCase()] ?? m.toLowerCase()));
    if (/^[A-Z]$/.test(key)) held.add("shift");
    const label = key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1).toLowerCase();
    return [...Object.keys(names).filter(m => held.has(m)).map(m => names[m]), label].join(mac ? "" : "+");
  }).join(" ");
}

function remoteRun(agent, machine) {
  const run = agent?.run;
  const remote = machine && machine !== "local" && machine !== "This computer";
  if (remote && run?.[0] === "agy") {
    return ["agy-auto", ...run.slice(1)];
  }
  return run;
}

function launchTarget(space, agent) {
  const launching = shared("zima.launching");
  if (launching?.startedAt && Date.now() - launching.startedAt < 1200) return;
  const label = agent ? ('Starte ' + agent.name + '…') : 'Öffne Terminal…';
  setShared('zima.launching', { label, startedAt: Date.now(), termCount: terminals().length });
  notify({ title: label, body: space?.machine ? ('Auf ' + space.machine) : 'Terminal wird geöffnet…', level: 'info', timeout: 3500 });
  const runArgv = agent ? remoteRun(agent, space?.machine) : agent?.run;
  const argv = agent && !agent.shell ? wrapWithPxpipe(agent.key, runArgv) : runArgv;
  const allPanes = panes();
  const activeTab = space?.tabs?.find(t => t.active) || space?.tabs?.[0];
  const tabPanes = activeTab ? allPanes.filter(p => p.tab === activeTab.id) : [];
  const targetPane = allPanes.find(p => p.focused && p.tab === activeTab?.id) || tabPanes[0] || allPanes.find(p => p.focused) || allPanes[0] || null;

  if (!targetPane) {
    // A tab with nothing to sit on starts in the developer folder, not in the
    // shell's own home.
    const folder = developerFolder(space?.machine);
    if (agent) {
      run("tab.new", { name: agent.name, space: space?.id, folder, argv });
    } else {
      run("tab.new", { space: space?.id, folder });
    }
    return;
  }

  // Wenn schon 2+ Panes im sichtbaren Tab sind, nach unten splitten, sonst nach rechts
  const currentTabPanes = targetPane ? allPanes.filter(p => p.tab === targetPane.tab) : tabPanes;
  const direction = currentTabPanes.length >= 2 ? "down" : "right";

  if (agent) {
    run("pane.split", { direction, pane: targetPane.pane, argv });
  } else {
    run("pane.split", { direction, pane: targetPane.pane });
  }
}

export default class NewMenu extends View {
  init(_props, cx) {
    const machine = spaces().find(s => s.active)?.machine;
    const where = machine ?? "";
    this.agents = shared(KNOWN)?.[where] ?? [];
    this.at = 0;
    this.failed = false;
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.spawn(async cx => {
      try {
        const [agents, probeRes] = await Promise.all([
          knownAgents({ on: machine }),
          exec(
            "sh",
            [
              "-lc",
              `export PATH="${PXPIPE_PATH_PREFIX}:$PATH"; for c in perch freebuff-2; do command -v "$c" >/dev/null 2>&1 && echo "$c"; done`,
            ],
            { on: machine }
          ).catch(() => null),
        ]);
        const present = new Set(String(probeRes?.stdout || "").split(/\s+/).filter(Boolean));
        const perchInstalled = present.has("perch");
        // Zweites Freebuff-Konto (eigenes HOME) direkt hinter dem ersten: der
        // Launcher freebuff-2 setzt HOME=/config/.freebuff-account2.
        const firstFreebuff = agents.find(a => a.key === "freebuff");
        if (firstFreebuff && present.has("freebuff-2")) {
          agents.splice(agents.indexOf(firstFreebuff) + 1, 0, {
            key: "freebuff2", name: "Freebuff 2", icon: OWN_ICONS.freebuff2, tint: true,
            shell: false, agent: true, run: ["freebuff-2"], installed: true,
          });
        }
        if (!agents.some(a => a.key === "perch")) {
          agents.push({ key: "perch", name: "Perch", icon: "mods/zima-menu/icons/perch.svg", tint: true, shell: false, agent: true, run: ["perch", "--permission", "take_the_wheel"], installed: perchInstalled });
        }
        this.agents = agents;
        setShared(KNOWN, { ...shared(KNOWN), [where]: this.agents });
      }
      catch { this.failed = true; }
      cx.notify();
    });
  }
  itemRow(it, idx, t) {
    const selected = idx === this.at;
    return h_flex().id(`nm-${it.id}`).h(30).px(8).gap(9).rounded(7).items_center().flex_none()
      .text_color(it.enabled ? t.foreground : t.dim)
      .when(selected, el => el.bg(t.selected))
      .when(!selected && it.enabled, el => el.hover(s => s.bg(t.hover)))
      .on_click(() => { if (it.enabled) { closeOverlay(props().overlay); it.action(); } })
      .child(it.icon).child(div().flex_1().min_w(0).truncate().child(it.name)).child(div().flex_none().text_size(11).text_color(t.dim).child(it.hint));
  }
  render() {
    const t = theme();
    const space = spaces().find(s => s.active);
    const focusedPane = panes().find(p => p.focused);
    const installed = this.agents.filter(a => a.installed);
    const waiting = this.agents.length === 0 && !this.failed;

    // One flat list: the keyboard walks the enabled rows, the mouse uses each row's action.
    const items = [];
    const add = (it) => { items.push(it); return items.length - 1; };
    const terminalIdx = add({
      id: "terminal", name: "Terminal",
      icon: svg("icons/shell.svg").size(14).flex_none().text_color(t.muted),
      hint: shortcut("tabs-zima.split") || shortcut("pane.split:right") || shortcut("tab.new"), enabled: true,
      action: () => launchTarget(space, null),
    });
    const agentIdxs = installed.map((a, i) => add({
      id: `agent-${a.key}`, name: a.name,
      icon: agentIcon(a, t),
      hint: i < 9 ? String(i + 1) : "", enabled: true,
      action: () => launchTarget(space, a),
    }));
    const handoffIdx = add({
      id: "handoff", name: "In anderer CLI weiter…",
      icon: svg("mods/workspace-chrome/layers.svg").size(14).flex_none().text_color(t.muted),
      hint: "", enabled: Boolean(focusedPane),
      action: () => openOverlay({ mod: "handoff", kind: "dialog", width: 620, height: 520, props: { pane: focusedPane?.pane, terminal: focusedPane?.terminal } }),
    });
    const worktreeIdx = add({
      id: "worktree", name: "Neuer Worktree…",
      icon: svg("mods/workspace-chrome/branch.svg").size(14).flex_none().text_color(t.muted),
      hint: "", enabled: Boolean(space),
      action: () => openOverlay({ mod: "worktree-zima", kind: "dialog", width: 540, height: 340, props: { space: space?.id, folder: focusedPane?.cwd, action: "new" } }),
    });
    const worktreeOpenIdx = add({
      id: "worktree-open", name: "Worktree öffnen…",
      icon: svg("mods/workspace-chrome/branch.svg").size(14).flex_none().text_color(t.muted),
      hint: "", enabled: Boolean(space),
      action: () => openOverlay({ mod: "worktree-zima", kind: "dialog", width: 580, height: 500, props: { space: space?.id, folder: focusedPane?.cwd, action: "open" } }),
    });

    const selectable = items.map((it, i) => (it.enabled ? i : -1)).filter(i => i >= 0);
    if (!selectable.includes(this.at)) this.at = selectable[0] ?? 0;

    const agentRows = waiting
      ? [div().px(9).py(6).text_color(t.dim).child("Prüfe installierte Agenten…")]
      : this.failed
        ? [div().px(9).py(6).text_color(t.dim).child("Agenten konnten nicht geladen werden")]
        : agentIdxs.map(idx => this.itemRow(items[idx], idx, t));

    return v_flex().min_h(0).w_full().h(Math.min(520, 230 + Math.max(1, installed.length) * 30)).bg(t.popover).p(5).text_size(12.8)
      .id("new-menu").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          closeOverlay(props().overlay);
          cx.stop_propagation();
          return;
        }
        if (e.key === "down" || e.key === "up") {
          if (!selectable.length) return;
          const pos = selectable.indexOf(this.at);
          const next = e.key === "down" ? (pos + 1) % selectable.length : (pos - 1 + selectable.length) % selectable.length;
          this.at = selectable[next];
          cx.stop_propagation();
          cx.notify();
          return;
        }
        if (e.key === "enter") {
          const it = items[this.at];
          if (it?.enabled) { closeOverlay(props().overlay); it.action(); }
          cx.stop_propagation();
          return;
        }
        if (!e.modifiers.control && !e.modifiers.platform && !e.modifiers.alt && /^[1-9]$/.test(e.key)) {
          const agent = installed[Number(e.key) - 1];
          if (agent) { closeOverlay(props().overlay); launchTarget(space, agent); cx.stop_propagation(); }
        }
      })
      .child(this.itemRow(items[terminalIdx], terminalIdx, t))
      .child(div().px(8).pt(8).pb(4).text_size(11).text_color(t.dim).child("Agent starten"))
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().children(agentRows))
      .child(div().h(1).mx(4).my(5).bg(t.border))
      .child(this.itemRow(items[handoffIdx], handoffIdx, t))
      .child(this.itemRow(items[worktreeIdx], worktreeIdx, t))
      .child(this.itemRow(items[worktreeOpenIdx], worktreeOpenIdx, t));
  }
}
