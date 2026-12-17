import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, setShared, layout, settings, nextCommand, terminals, exec, checking } from "herdr";

function developerFolder(machine) {
  return machine === "zima-orca" ? "/home/andreas/projects/ysamjo" : "/Users/family/Developer";
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();

// Herdr prepends the program name to a reported OSC 7501 title ("Freebuff: …").
// In a row that already has the agent icon and colour, that prefix is noise.
function plainTitle(s, prog) {
  const text = clean(s);
  const name = clean(prog).toLowerCase();
  if (!name) return text;
  const m = /^([^:]{1,40}):\s+(.+)$/.exec(text);
  return m && m[1].toLowerCase() === name ? m[2] : text;
}

function lead(tab, all) {
  const mine = all.filter(p => p.tab === tab.id && p.terminal);
  return mine.find(p => p.program?.agent) ?? mine.find(p => p.focused) ?? mine[0];
}

// As the agents list titles a tab, but an unnamed tab without a telling live title shows its program, never its number.
function tabName(tab, all) {
  const l = lead(tab, all);
  const prog = l?.program?.name;
  const live = plainTitle(l?.title, prog);
  const telling = live && live !== prog && !/^[~\/]|^[A-Za-z]:\\/.test(live) && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  if ((!tab.named || tab.name === prog) && telling) return live;
  if (tab.named && !/^tb\d+$/.test(tab.name)) return tab.name;
  return prog ?? all.find(p => p.tab === tab.id)?.program?.name ?? "Terminal";
}

export default class Tabs extends View {
  init(_props, cx) {
    this.pressed = null;
    this.launchTimer = false;
    this.agyAccount = null;
    this.agyAccountPath = null;
    this.agyRefreshing = false;
    if (!checking()) {
      this.refreshAgy(cx);
      cx.timer.every(30000, cx => this.refreshAgy(cx));
    }
    cx.spawn(async () => {
      for (;;) {
        const command = await nextCommand();
        if (command === "open-usage") { run("layout.show", { id: "usage-panel" }); }
        else if (command === "split") this.splitPane();
      }
    });
  }

  splitPane() {
    const space = spaces().find(s => s.active);
    const allPanes = panes();
    const activeTab = space?.tabs?.find(t => t.active) || space?.tabs?.[0];
    const tabPanes = activeTab ? allPanes.filter(p => p.tab === activeTab.id) : [];
    const targetPane = activeTab
      ? (tabPanes.find(p => p.focused) || tabPanes[0] || null)
      : null;

    if (!targetPane) {
      run("tab.new", { ...(space ? { space: space.id } : {}), folder: developerFolder(space?.machine) });
      return;
    }

    const zoomedPane = activeTab.zoomed ? tabPanes.find(p => p.zoomed) : null;
    if (zoomedPane) {
      run("pane.zoom", { pane: zoomedPane.pane });
    }

    // Bei 2+ Panes im aktiven Tab nach unten splitten, sonst nach rechts (wie in new-menu-zima)
    const direction = tabPanes.length >= 2 ? "down" : "right";
    run("pane.split", { direction, pane: targetPane.pane });
  }

  async refreshAgy(cx) {
    if (this.agyRefreshing) return;
    if (window()?.visible === false) return;
    const active = spaces().find(s => s.active);
    if (active?.machine !== "zima-orca") return;
    this.agyRefreshing = true;
    let path;
    try {
      const result = await exec("cat", ["/config/.agy-current"], { on: "zima-orca" });
      if (result.code !== 0) return;
      path = result.stdout.trim();
    } catch {
      return;
    } finally {
      this.agyRefreshing = false;
    }
    const match = path.match(/\/config\/\.agy-account(\d+)/);
    const account = path === "/config" ? "AGY #1" : match ? `AGY #${match[1]}` : null;
    if (account === this.agyAccount && path === this.agyAccountPath) return;
    this.agyAccount = account;
    this.agyAccountPath = path;
    cx.notify();
  }

  // Kein Datei-/Changes-Panel mehr: die rechte Spalte gehoert allein der
  // Usage-Sidebar. Deshalb gibt es hier nichts zu togglen und nichts zu merken.

  render(cx) {
    const t = theme();
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    let launching = shared("zima.launching");
    if (launching && launching.startedAt) {
      const elapsed = Date.now() - launching.startedAt;
      const finished = elapsed > 12000
        || (typeof launching.termCount === "number" && terminals().length > launching.termCount);
      if (finished && elapsed >= 600) {
        setShared("zima.launching", null);
        launching = null;
      } else if (!this.launchTimer) {
        this.launchTimer = true;
        cx.timer.after(800, (cx) => {
          this.launchTimer = false;
          cx.notify();
        });
      }
    }
    const stop = (_e, cx) => cx.stop_propagation();
    // Toolbar buttons: one 26x26 square, a 15px icon, the same hover and a tooltip.
    const button = (id, label, action, tip) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim)
      .hover(s => s.bg(t.hover).text_color(t.foreground))
      .when(Boolean(tip), el => el.tooltip(tip))
      .on_mouse_down("left", stop).on_click(action).child(label);
    const item = (c, i) => {
      const program = panes().find(p => p.tab === c.id && p.program?.agent)?.program ?? panes().find(p => p.tab === c.id)?.program;
      const name = tabName(c, panes());
      return h_flex().id(`tab-${c.id}`).h(29).px(10).when(c.active, el => el.pr(5)).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
        .border(1).border_color(c.active ? t.border : t.chrome).bg(c.active ? t.raised : t.chrome).text_color(c.active ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "zima-menu", kind: "popup", width: 268, height: 500, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(svg(program.icon).size(14).text_color(t.muted)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).size(20).flex().items_center().justify_center().rounded(4).text_color(t.dim)
          .tooltip("Close tab")
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); })
          .child(svg("mods/pane/close.svg").size(14))));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    return h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.chrome)
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel(e => { if (Math.abs(e.delta.y) >= 1) run(e.delta.y > 0 ? "tab.prev" : "tab.next"); })
      .when(Boolean(sidebar?.hidden) || (sidebar?.size?.px ?? Infinity) < 160, el => el.child(button("sidebar-expand", svg("mods/workspace-chrome/sidebar.svg").size(15), () => {
        setShared("sidebar.collapsed", false);
        if (sidebar?.hidden) run("layout.show", { id: "sidebar" });
        if ((sidebar?.size?.px ?? Infinity) < 160) run("layout.resize", { id: "sidebar", px: shared("sidebar.width") ?? 268 });
      }, "Show sidebar (\u2318B)")).child(div().w(4).flex_none()))
      .when(Boolean(sidebar?.hidden && space), el => el.child(this.spaceChip(t, space)).child(div().w(4).flex_none()))
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scrollbar().children(shown.map(item)))
      .when(space?.machine === "zima-orca" && Boolean(this.agyAccount), el => el.child(
        h_flex().id('agy-badge').h(24).px(7).gap(5).flex_none().items_center().rounded(6).bg(t.chrome).border(1).border_color(t.border).text_size(11).text_color(t.dim).tooltip('Aktives Antigravity-Konto (zima-orca): ' + this.agyAccountPath).child(svg('icons/antigravity.svg').size(12).flex_none().text_color(t.dim)).child(this.agyAccount)
      ))
      .when(launching && launching.startedAt, el => el.child(
        h_flex().id('launching-pill').h(24).px(8).gap(6).flex_none().items_center().rounded(6).bg(t.raised).border(1).border_color(t.border).text_size(11.5).text_color(t.muted).child(svg('mods/workspace-chrome/spinner.svg').size(12).flex_none().text_color(t.working).spin(900)).child(launching.label || 'Startet…')
      ))
      .child(button("tab-new", svg("mods/workspace-chrome/plus.svg").size(15), () => openOverlay({ mod: "new-menu-zima", kind: "popup", width: 270, height: 530 }), "New tab"))
      .when(w?.buttons, el => el.child(button("minimize", svg("mods/tabs-zima/win-min.svg").size(15), () => run("window.minimize"), "Minimize"))
        .child(button("maximize", svg(`mods/tabs-zima/${w.maximized ? "win-restore" : "win-max"}.svg`).size(15), () => run("window.maximize"), w.maximized ? "Restore" : "Maximize"))
        .child(button("close-window", svg("mods/tabs-zima/win-close.svg").size(15), () => run("window.close"), "Close window")));
  }

  // Where you are while the sidebar is hidden; opens the picker, as the Terminals layout's chip does.
  spaceChip(t, space) {
    return h_flex().id("space-chip").h(29).px(10).gap(6).rounded(7).items_center().flex_none().text_size(12.8)
      .border(1).border_color(t.chrome).bg(t.chrome).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => openOverlay({ mod: "project-picker", kind: "dialog", width: 580, height: 500, props: { machine: space.machine ?? null } }))
      .child(svg(`mods/workspace-chrome/${space.machine ? "server" : "monitor"}.svg`).size(14).text_color(t.dim))
      .child(div().max_w(140).truncate().child(space.machine ?? "This computer"))
      .child(div().text_color(t.dim).child("/"))
      .child(div().max_w(170).truncate().text_color(t.foreground).child(space.name))
      .child(svg("mods/workspace-chrome/chevron-down.svg").size(13).text_color(t.dim));
  }
}
