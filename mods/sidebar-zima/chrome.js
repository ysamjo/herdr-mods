// The sidebar's head: Herdr's mark, its name and the two things you reach for
// from here — search and folding the sidebar away.

import { View, div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, run, window, shared, setShared, layout, spaces, terminals, panes, exec, hc, notify, checking } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail, or back to the width it had. On macOS the traffic lights sit over the tab bar while collapsed.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : 44 });
}

// ---- AGY quota guard --------------------------------------------------------
// A running agy cannot change its account: the credentials hang off $HOME, and
// agy-auto only chooses one at start. When a conversation runs into its limit
// agy prints "RESOURCE_EXHAUSTED (code 429): Individual quota reached. Please
// upgrade your subscription to increase your limits. Resets in 112h…" and then
// sits there. So: read the screens of the agy terminals, and on that line hand
// the conversation over the way zima-menu's handoff does — context file, fresh
// agy-auto in a split, which picks the account with the most quota left.
// MODEL_CAPACITY_EXHAUSTED is bewusst raus: Kapazitaet ist modellweit und
// transient — ein Kontowechsel hilft nicht und wuerde nur das Terminal als
// "erledigt" verbrauchen.
const QUOTA_HIT = /Individual quota reached|RESOURCE_EXHAUSTED/i;
const AGY_ARGV = ["--dangerously-skip-permissions", "--model", "gemini-3.8-flash"];
// Where agy-auto keeps its accounts; the guard only acts on that machine.
const AGY_MACHINE = "zima-orca";
const AGY_COOLDOWN = 5 * 60 * 1000;
const AGY_SCAN = 15000;

// The program a terminal runs, not its title: an agent writing "agy" in its
// output must not make a shell look like agy.
function runsAgy(t) {
  const p = t.program ?? {};
  return [p.key, p.name, p.icon, p.cmd, t.agent, t.command].some((v) => typeof v === "string" && /agy|antigravity/i.test(v));
}

const machineOf = (address) => (typeof address === "string" && address.includes("/") ? address.split("/")[0] : null);

// The most weekly quota (%) of any account that is actually usable: BOTH
// windows (5h and weekly, minimum across model families) must have budget
// left — the same rule agy-auto applies, so the guard never hands over to a
// fresh terminal that hits the 5h wall again at once. 0 = read, but nothing
// usable; -1 = could not tell.
async function bestUsableLeft(on) {
  const script = [
    "best=-1; seen=0",
    'isnum() { case "$1" in ""|*[!0-9]*) return 1 ;; esac; }',
    'for h in /config /config/.agy-account[0-9]*; do',
    '  [ -d "$h" ] || continue',
    `  pair=$(timeout 30 env HOME="$h" agy --print /usage 2>/dev/null | awk -F'\\t' '/Limit Remaining/ {v=$3; gsub(/[%[:space:]]/,"",v); if (v !~ /^[0-9]+$/) next; if ($2 ~ /Five Hour/) { if (f5 == "" || v+0 < f5+0) f5 = v+0 } else if ($2 ~ /Weekly/) { if (fw == "" || v+0 < fw+0) fw = v+0 } } END { print (f5 == "" ? "" : f5) "|" (fw == "" ? "" : fw) }')`,
    '  f5=${pair%%|*}; fw=${pair##*|}',
    '  isnum "$f5" && isnum "$fw" || continue',
    '  seen=1',
    '  if [ "$f5" -gt 0 ] && [ "$fw" -gt 0 ] && [ "$fw" -gt "$best" ]; then best=$fw; fi',
    "done",
    'if [ "$best" -ge 0 ]; then echo "$best"; elif [ "$seen" = 1 ]; then echo 0; else echo -1; fi',
  ].join("\n");
  const res = await exec("sh", ["-c", script], { on, timeout: 120000 }).catch(() => null);
  const n = parseInt((res?.stdout ?? "").trim(), 10);
  return Number.isFinite(n) ? n : -1;
}

export default class Chrome extends View {
  init(_props, cx) {
    // `herdr-app check` loads the mod with live exec: never poll there.
    this.agyHandled = new Set();
    this.agyBusy = false;
    this.agyLast = 0;
    this.rail = false;
    this.brandPx = 46;
    if (!checking()) {
      cx.timer.every(AGY_SCAN, (cx) => this.guardAgy(cx));
      cx.timer.every(400, () => this.watchNarrow());
    }
  }

  async guardAgy(cx) {
    if (this.agyBusy || window()?.visible === false) return;
    this.agyBusy = true;
    try {
      for (const t of terminals()) {
        if (!t.address || !runsAgy(t) || this.agyHandled.has(t.address)) continue;
        // Local addresses have no machine prefix (null) — only the machine
        // whose accounts agy-auto manages may be handed over.
        if (machineOf(t.address) !== AGY_MACHINE) continue;
        const screen = (await hc(["read", "--lines", "30", t.address]).catch(() => null))?.stdout ?? "";
        if (!QUOTA_HIT.test(screen)) continue;
        // Only a switch that actually launched consumes the terminal;
        // cooldown or empty quota leaves it for the next scan.
        if (await this.switchAgy(t, screen)) {
          this.agyHandled.add(t.address);
          cx.notify();
        }
      }
    } finally {
      this.agyBusy = false;
    }
  }

  // Hand the conversation to a fresh agy-auto, which switches the account itself
  // (it keeps /config/.agy-current and picks the best remaining quota).
  // Returns false when nothing was launched (cooldown, no usable account) —
  // the caller then leaves the terminal unhandled and the next scan retries.
  async switchAgy(term, screen) {
    if (Date.now() - this.agyLast < AGY_COOLDOWN) return false;
    const on = AGY_MACHINE;
    const left = await bestUsableLeft(on);
    if (left === 0) {
      notify({ title: "AGY: kein Konto nutzbar", body: "Kein Konto hat noch 5h- und Wochen-Quota. Später weiter oder Konto hinzufügen.", level: "warning", timeout: 10000 });
      return false;
    }

    const pane = panes().find((p) => p.terminal === term.address) ?? null;
    const cwd = pane?.cwd || term.cwd || "/home/andreas/projects/ysamjo";
    const note = "Das vorige Antigravity-Konto hat sein Limit erreicht; du läufst jetzt auf dem nächsten Konto.";

    // Context file, as zima-menu's handoff writes it: screen, diff, status.
    try {
      const [diff, status] = await Promise.all([
        exec("git", ["diff", "--stat"], { cwd, on }).catch(() => null),
        exec("git", ["status", "--short", "--branch"], { cwd, on }).catch(() => null),
      ]);
      const chunks = [
        "# Projekt-Kontextubergabe (AGY-Kontowechsel)",
        `- **Zeitpunkt:** ${new Date().toLocaleString("de-DE")}`,
        `- **Quell-Terminal:** \`${term.address}\``,
        `- **Verzeichnis:** \`${cwd}\``,
        `- **Grund:** ${note}`,
        `\n## Letzte Terminalausgabe (Quell-Agent)\n\`\`\`text\n${screen.trim().slice(-20000)}\n\`\`\``,
      ];
      if (diff?.stdout?.trim()) chunks.push(`\n## Git Diff\n\`\`\`text\n${diff.stdout.trim()}\n\`\`\``);
      if (status?.stdout?.trim()) chunks.push(`\n## Git Status\n\`\`\`text\n${status.stdout.trim()}\n\`\`\``);
      chunks.push("\n---\n*Hinweis an den neuen Agenten:* Lies die obige Kontextubergabe aufmerksam durch und führe die bisherige Aufgabe nahtlos fort. Führe KEINE herdr/hc Status- oder Notification-Befehle aus!");
      const file = `${cwd}/.herdr-handoff-context.md`;
      const body = chunks.join("\n") + "\n";
      const write = `cat << 'HERDR_CTX_EOF' > "${file}"\n${body}\nHERDR_CTX_EOF\n`
        + "if [ -d .git ] && ! grep -qxF .herdr-handoff-context.md .git/info/exclude 2>/dev/null; then echo .herdr-handoff-context.md >> .git/info/exclude; fi";
      await exec("sh", ["-c", write], { cwd, on }).catch(() => null);
    } catch (_) { /* without the file agy still starts on the other account */ }

    const prompt = `Lies .herdr-handoff-context.md für den bisherigen Kontext und führe die bisherige Aufgabe fort. ${note}`;
    const argv = ["agy-auto", ...AGY_ARGV, "-i", prompt];
    this.agyLast = Date.now();

    if (pane) {
      const siblings = panes().filter((p) => p.tab === pane.tab).length;
      run("pane.split", { direction: siblings >= 2 ? "down" : "right", pane: pane.pane, argv });
    } else {
      const space = spaces().find((s) => s.active);
      run("tab.new", { name: "AGY", folder: cwd, argv, ...(space ? { space: space.id } : {}) });
    }

    notify({
      title: "AGY: Konto automatisch gewechselt",
      body: left > 0
        ? `Limit erreicht — Kontext übergeben, bestes Konto hat ${left}% Wochen-Quota.`
        : "Limit erreicht — Kontext übergeben, Restquota unbekannt.",
      level: "info",
      timeout: 8000,
    });
    return true;
  }

  // Hovering any part of the sidebar stamps this; watchNarrow folds it back
  // once the pointer has left every part for a beat.
  hoverSidebar() {
    setShared("sidebar.hoverAt", Date.now());
    const sb = find(layout(), "sidebar");
    if (shared("window.narrow") === true && sb && !sb.hidden && (sb.size?.px ?? 268) < 160)
      run("layout.resize", { id: "sidebar", px: shared("sidebar.width") ?? 268 });
  }

  // Small window (the usage part reports it via shared "window.narrow"): fold the
  // left sidebar to its rail. Hovering any part of it opens it again at the
  // remembered width; leaving folds it back to that same width only.
  watchNarrow() {
    const sb = find(layout(), "sidebar");
    // On macOS the traffic lights sit over the collapsed rail's brand row, so
    // the row grows and the search button aligns to its bottom, clear of them.
    const w = window();
    const macRail = w?.platform === "macos" && !w?.fullscreen && narrow();
    const brandPx = macRail ? 64 : 46;
    if (this.brandPx !== brandPx) {
      this.brandPx = brandPx;
      run("layout.resize", { id: "brand", px: brandPx });
    }
    if (!sb || sb.hidden) { this.rail = false; return; }
    const px = sb.size?.px ?? 268;
    const narrowWin = shared("window.narrow") === true || (shared("work.width") ?? Infinity) < 1200;
    const hovering = Date.now() - (shared("sidebar.hoverAt") ?? 0) < 800;
    if (px >= 160 && !narrowWin && shared("sidebar.width") !== px) setShared("sidebar.width", px);
    const wide = shared("sidebar.width") ?? 268;
    if (narrowWin && px >= 160 && !hovering && px === wide) {
      run("layout.resize", { id: "sidebar", px: 44 });
      this.rail = true;
    } else if (!narrowWin && this.rail && px < 160) {
      run("layout.resize", { id: "sidebar", px: wide });
      this.rail = false;
    }
  }

  button(id, icon, tip, action) {
    const t = theme();
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted)
      .hover(s => s.bg(t.hover).text_color(t.foreground))
      .tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(action).child(svg(icon).size(15));
  }

  render() {
    const t = theme();
    const w = window();
    const collapsed = narrow();
    const mac = w?.platform === "macos" && !w?.fullscreen;
    return h_flex().size_full().bg(t.chrome).pl(collapsed ? 6 : 14).pr(collapsed ? 6 : 8).gap(4).items_center().text_size(13.5)
      .on_hover((on) => { if (on) this.hoverSidebar(); })
      .when(mac && !collapsed, el => el.pl(76))
      .when(collapsed && mac, el => el.items_end().pb(6))
      .when(!collapsed, el => el.child(h_flex().flex_1().gap(8).items_center()
        .child(image("frame/welcome/herdr.png").size(20).rounded(5))
        .child(div().font_semibold().text_color(t.foreground).child("Herdr"))))
      .when(collapsed, el => el.child(div().flex_1()))
      // Search stays reachable in the rail too — it is the only button that
      // fits next to the traffic lights / in 44 px. Expanding stays on ⌘B,
      // the tab bar's expand chip and hover (narrow window).
      .child(this.button("chrome-search", "mods/workspace-chrome/search.svg", "Find in all terminals (\u2318F)", () => run("mod.open", { name: "hcfind" })))
      .when(!collapsed, el => el.child(this.button("chrome-sidebar", "mods/workspace-chrome/sidebar.svg",
        "Hide sidebar (\u2318B)", toggleSidebar)));
  }
}
