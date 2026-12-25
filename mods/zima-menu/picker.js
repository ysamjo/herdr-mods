import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import { run, props, closeOverlay, theme, spaces, exec, pickFolder, notify, setShared, shared, terminals } from "herdr";

const PXPIPE_PATH_PREFIX = "$HOME/.local/bin:$HOME/.opencode/bin:/opt/homebrew/bin:/usr/local/bin:/config/.npm-global/bin:/config/.local/bin";
const PXPIPE_CODEX_ROUTES = " --route 'api.openai.com/v1/*=http://127.0.0.1:47821' --route 'chatgpt.com/backend-api/codex/*=http://127.0.0.1:47821'";

/**
 * The folder every new terminal and workspace starts on: the developer home,
 * mirrored per machine (`~/Developer` on the Mac, the repo root of the Zima
 * workspace), so both places open the same place by default.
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

export function getAvailableClis(machine) {
  const isMac = !machine || machine === "local" || machine === "This computer" || machine === "";
  const agy = { key: "agy", name: "Antigravity (AGY)", cmd: isMac ? "agy" : "agy-auto", args: ["--dangerously-skip-permissions", "--model", "gemini-3.8-flash"] };
  const freebuff = { key: "freebuff", name: "Freebuff", cmd: "freebuff", args: [] };
  // Zweites Freebuff-Konto: eigenes HOME, siehe /config/.local/bin/freebuff-2
  const freebuff2 = { key: "freebuff2", name: "Freebuff 2", cmd: "freebuff-2", args: [] };
  const opencode = { key: "opencode", name: "OpenCode", cmd: "opencode", args: ["--auto"] };
  const pi = { key: "pi", name: "Pi", cmd: "free-pi-cli", args: [] };
  const codebuddy = { key: "codebuddy", name: "Codebuddy", cmd: "codebuddy", args: ["--dangerously-skip-permissions"] };
  const cline = { key: "cline", name: "Cline", cmd: "cline", args: ["--tui"] };
  const perch = { key: "perch", name: "Perch", cmd: "perch", args: ["--permission", "take_the_wheel"] };

  if (isMac) {
    return [agy, freebuff, opencode, pi, codebuddy, cline, perch];
  }
  return [
    { key: "claude", name: "Claude Code", cmd: "claude", args: ["--dangerously-skip-permissions"] },
    freebuff,
    freebuff2,
    agy,
    opencode,
    pi,
    codebuddy,
    cline,
    perch,
  ];
}

// Native CLI glyphs, the same set Herdr uses in its own menus.
function cliIcon(key, t, size = 13) {
  if (key === "claude") return svg("icons/claude.svg").size(size).flex_none().text_color(t.muted);
  if (key === "agy") return svg("icons/antigravity.svg").size(size).flex_none().text_color(t.muted);
  if (key === "opencode") return svg("icons/opencode.svg").size(size).flex_none().text_color(t.muted);
  if (key === "pi") return svg("icons/pi.svg").size(size).flex_none().text_color(t.muted);
  if (key === "codebuddy") return svg("mods/zima-menu/icons/codebuddy.svg").size(size).flex_none().text_color(t.muted);
  if (key === "cline") return svg("mods/zima-menu/icons/cline.svg").size(size).flex_none().text_color(t.muted);
  if (key === "freebuff" || key === "freebuff2") return svg("mods/zima-menu/icons/freebuff.svg").size(size).flex_none().text_color(t.muted);
  if (key === "perch") return svg("mods/zima-menu/icons/perch.svg").size(size).flex_none().text_color(t.muted);
  if (key === "shell") return svg("icons/shell.svg").size(size).flex_none().text_color(t.muted);
  return svg("icons/agent.svg").size(size).flex_none().text_color(t.muted);
}

export default class ProjectPicker extends View {
  init(_props, cx) {
    this.filter = "";
    this.input = InputState.new({ placeholder: "Projekt suchen (z.B. cam, budget, pairfob)..." });
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      this.at = 0;
      cx.notify();
    });
    this.input.on("submit", () => this.submit());
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());

    this.at = 0;
    this.handle = cx.focus_handle();
    this.projects = [];
    this.loading = true;
    this.busy = false;

    const p = props() ?? {};
    const space = spaces().find((s) => s.active);
    this.on = Object.prototype.hasOwnProperty.call(p, "machine") && p.machine !== undefined
      ? (p.machine || null)
      : (space?.machine ?? null);
    this.baseDir = this.on === "zima-orca" ? "/home/andreas/projects/ysamjo" : "/Users/family/Developer";
    this.clis = [...getAvailableClis(this.on), { key: "shell", name: "Terminal", cmd: "", args: [] }];
    this.selectedCli = this.clis[0]?.key || "agy";

    cx.spawn(async (cx) => {
      try {
        const candidateClis = getAvailableClis(this.on);
        const cmds = candidateClis.map((c) => c.cmd).join(" ");
        const [res, cliRes] = await Promise.all([
          exec("ls", ["-1", "-F", this.baseDir], { on: this.on }),
          exec(
            "sh",
            [
              "-lc",
              `export PATH="$HOME/.local/bin:$HOME/.opencode/bin:/opt/homebrew/bin:/usr/local/bin:/config/.npm-global/bin:/config/.local/bin:$PATH"; for c in ${cmds}; do command -v "$c" >/dev/null 2>&1 && echo "$c"; done`,
            ],
            { on: this.on }
          ).catch(() => null),
        ]);

        const installedSet = new Set(
          (cliRes?.stdout || "")
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean)
        );
        if (installedSet.size > 0) {
          this.clis = [
            ...candidateClis.filter((c) => installedSet.has(c.cmd)),
            { key: "shell", name: "Terminal", cmd: "", args: [] },
          ];
          if (!this.clis.some((c) => c.key === this.selectedCli)) {
            this.selectedCli = this.clis[0]?.key || "shell";
          }
        }

        const lines = (res?.stdout || "")
          .split("\n")
          .map((s) => s.trim())
          .filter((s) => s.endsWith("/"))
          .map((s) => s.slice(0, -1))
          .filter((s) => s && !s.startsWith(".") && s !== "node_modules");

        // The developer folder is the default pick on every machine, so it is
        // the first entry (and the one a plain Enter starts) wherever it sits.
        const home = developerFolder(this.on);
        this.projects = [
          { name: "Developer (Home)", path: home },
          ...lines
            .map((name) => ({ name, path: `${this.baseDir}/${name}` }))
            .filter((p) => p.path !== home),
        ];
      } catch (err) {
        this.error = String(err);
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  filtered() {
    const q = this.filter.toLowerCase().trim();
    if (!q) return this.projects;
    return this.projects.filter((p) => p.name.toLowerCase().includes(q));
  }

  submit() {
    const list = this.filtered();
    const sel = list[this.at] || list[0];
    if (sel) this.open(sel);
  }

  open(p) {
    if (this.busy) return;
    this.busy = true;
    const opt = props() ?? {};
    const cli = this.clis.find((c) => c.key === this.selectedCli);
    const argv = cli && cli.key !== "shell" ? wrapWithPxpipe(cli.key, [cli.cmd, ...cli.args]) : undefined;
    const tabName = cli && cli.key !== "shell" ? `${p.name} (${cli.name})` : p.name;
    const label = `Starte ${p.name}…`;
    setShared("zima.launching", { label, startedAt: Date.now(), termCount: terminals().length });
    notify({ title: label, body: this.on ? `Auf ${this.on}` : "Terminal wird geöffnet…", level: "info", timeout: 3500 });

    if (opt.mode === "tab") {
      const space = spaces().find((s) => s.active);
      run("tab.new", { name: tabName, folder: p.path, space: space?.id, argv });
    } else {
      run("space.new", { name: p.name, folder: p.path, machine: this.on ?? "", argv });
    }
    closeOverlay(opt.overlay);
  }

  browseDisk(cx) {
    if (this.busy) return;
    this.busy = true;
    const opt = props() ?? {};
    const cli = this.clis.find((c) => c.key === this.selectedCli);
    const argv = cli && cli.key !== "shell" ? wrapWithPxpipe(cli.key, [cli.cmd, ...cli.args]) : undefined;
    cx.spawn(async () => {
      try {
        const chosen = await pickFolder({ prompt: "Ordner auf der Festplatte wählen" });
        if (chosen) {
          const name = chosen.split("/").filter(Boolean).pop() || "project";
          const label = `Starte ${name}…`;
          setShared("zima.launching", { label, startedAt: Date.now(), termCount: terminals().length });
          notify({ title: label, body: this.on ? `Auf ${this.on}` : "Terminal wird geöffnet…", level: "info", timeout: 3500 });
          run("space.new", { name, folder: chosen, machine: this.on ?? "", argv });
        }
      } finally {
        this.busy = false;
        closeOverlay(opt.overlay);
      }
    });
  }

  key(e, cx) {
    const list = this.filtered();
    if (e.key === "down") {
      if (!list.length) return;
      this.at = Math.min(list.length - 1, this.at + 1);
      cx.stop_propagation();
      cx.notify();
    } else if (e.key === "up") {
      if (!list.length) return;
      this.at = Math.max(0, this.at - 1);
      cx.stop_propagation();
      cx.notify();
    } else if (e.key === "escape") {
      closeOverlay(props()?.overlay);
      cx.stop_propagation();
    }
  }

  render() {
    const t = theme();
    const list = this.filtered();
    const activeCliName = this.clis.find((c) => c.key === this.selectedCli)?.name || "AGY";

    return v_flex()
      .id("project-picker")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .p(16)
      .gap(8)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(
        h_flex()
          .items_center()
          .justify_between()
          .child(
            h_flex()
              .gap(8)
              .items_center()
              .child(svg("mods/workspace-chrome/folder.svg").size(16).text_color(t.muted))
              .child(div().text_size(14.5).font_semibold().child("Projekt öffnen"))
              .child(div().text_size(11).text_color(t.dim).child(this.on || "Lokal"))
          )
          .child(div().text_size(11).text_color(t.dim).child("Esc"))
      )
      .child(
        div()
          .text_size(11.5)
          .text_color(t.dim)
          .child(`Ordner: ${this.baseDir} (${this.projects.length} Projekte)`)
      )
      .child(
        Input.new(this.input)
          .h(32)
          .px(10)
          .rounded(6)
          .border_1()
          .border_color(t.input)
          .bg(t.background)
          .text_size(12.5)
      )
      .child(
        h_flex()
          .gap(6)
          .flex_wrap()
          .items_center()
          .child(div().text_size(11.5).text_color(t.dim).child("Mit CLI starten:"))
          .children(
            this.clis.map((c) => {
              const active = this.selectedCli === c.key;
              return h_flex()
                .id(`cli-pill-${c.key}`)
                .h(26)
                .px(8)
                .gap(6)
                .rounded(6)
                .items_center()
                .cursor_pointer()
                .text_size(11)
                .border_1()
                .border_color(active ? t.accent : t.border)
                .bg(active ? t.selected : t.background)
                .text_color(active ? t.foreground : t.muted)
                .hover((s) => s.bg(t.hover))
                .on_click((_e, cx) => {
                  this.selectedCli = c.key;
                  cx.notify();
                })
                .child(cliIcon(c.key, t, 13))
                .child(div().text_size(11).child(c.name));
            })
          )
      )
      .child(
        div()
          .relative()
          .flex_1()
          .min_h(0)
          .child(
            v_flex()
              .id("proj-list")
              .size_full()
              .gap(2)
              .overflow_y_scroll()
              .when(this.loading, (el) =>
                el.child(
                  h_flex()
                    .p(14)
                    .gap(8)
                    .items_center()
                    .child(svg("mods/workspace-chrome/spinner.svg").size(13).text_color(t.working).spin(900))
                    .child(div().text_color(t.dim).child("Lade Projekte…"))
                )
              )
              .when(!this.loading && list.length === 0, (el) =>
                el.child(div().p(14).text_color(t.dim).child("Keine passenden Projekte gefunden."))
              )
              .children(
                list.map((p, i) =>
                  h_flex()
                    .id(`proj-${i}`)
                    .flex_none()
                    .h(30)
                    .px(9)
                    .gap(8)
                    .rounded(6)
                    .items_center()
                    .cursor_pointer()
                    .when(i === this.at, (el) => el.bg(t.selected))
                    .when(i !== this.at, (el) => el.hover((s) => s.bg(t.hover)))
                    .on_click(() => this.open(p))
                    .child(svg("mods/workspace-chrome/folder.svg").size(13).text_color(t.muted))
                    .child(div().flex_1().text_size(12.5).child(p.name))
                    .when(i === this.at, (el) =>
                      el.child(div().flex_none().text_size(11).text_color(t.dim).child(`${activeCliName} ↵`))
                    )
                )
              )
          )
          .child(Scrollbar.vertical("proj-list").absolute().inset_0())
      )
      .child(
        h_flex()
          .pt(8)
          .items_center()
          .justify_between()
          .border_t_1()
          .border_color(t.border)
          .child(
            h_flex()
              .id("btn-browse-disk")
              .h(28)
              .px(10)
              .gap(6)
              .rounded(6)
              .border_1()
              .border_color(t.border)
              .items_center()
              .cursor_pointer()
              .hover((s) => s.bg(t.hover))
              .on_click((_e, cx) => this.browseDisk(cx))
              .child(svg("mods/workspace-chrome/folder.svg").size(13).text_color(t.muted))
              .child(div().text_size(11.5).child("Ordner wählen…"))
          )
          .child(div().text_size(11).text_color(t.dim).child("↑↓ wählen · ↵ öffnen"))
      );
  }
}
