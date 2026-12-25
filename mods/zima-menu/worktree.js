// Worktree dialog with Zima CLI selection:
// { space, action: "new" | "open" | "remove" } or { folder, machine }.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import { run, props, closeOverlay, theme, spaces, panes, exec, home, notify, setShared, shared, terminals } from "herdr";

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
    { key: "agy", name: "AGY", cmd: isMac ? "agy" : "agy-auto", args: ["--dangerously-skip-permissions", "--model", "gemini-3.8-flash"] },
    { key: "opencode", name: "OpenCode", cmd: "opencode", args: ["--auto"] },
    { key: "pi", name: "Pi", cmd: "free-pi-cli", args: [] },
    { key: "codebuddy", name: "Codebuddy", cmd: "codebuddy", args: ["--dangerously-skip-permissions"] },
    { key: "cline", name: "Cline", cmd: "cline", args: ["--tui"] },
    { key: "freebuff", name: "Freebuff", cmd: "freebuff", args: [] },
    { key: "freebuff2", name: "Freebuff 2", cmd: "freebuff-2", args: [] },
    { key: "perch", name: "Perch", cmd: "perch", args: ["--permission", "take_the_wheel"] },
    { key: "shell", name: "Terminal", cmd: "", args: [] },
  );
  return list;
}

function place(s, all = panes()) {
  if (!s) return null;
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return all.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder || null;
}

const ROOT = (home) => `${home}/.herdr/worktrees`;
const tilde = (path, userHome) => {
  const [p, h] = [path, userHome].map((s) => (s ?? "").replace(/\\/g, "/"));
  return h && p.startsWith(h) ? `~${p.slice(h.length)}` : path;
};
const slug = (branch) => branch.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
const ago = (s) => {
  const d = Date.now() / 1000 - s;
  return d < 3600 ? `${Math.max(1, Math.round(d / 60))}m` : d < 86400 ? `${Math.round(d / 3600)}h` : d < 86400 * 60 ? `${Math.round(d / 86400)}d` : `${Math.round(d / 86400 / 30)}mo`;
};

async function checkouts(repo, on) {
  const list = await git(repo.main, ["worktree", "list", "--porcelain"], on);
  if (!list.ok) return [];
  const refs = await git(repo.main, ["for-each-ref", "--format=%(refname:short)%09%(committerdate:unix)", "refs/heads"], on);
  const when = new Map(refs.out.split("\n").map((l) => l.split("\t")).map(([b, at]) => [b, Number(at) || 0]));
  const out = [];
  for (const block of list.out.split(/\n\n+/)) {
    const lines = block.split("\n");
    const path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
    if (!path || lines.some((l) => l === "bare" || l.startsWith("prunable"))) continue;
    const branch = lines.find((l) => l.startsWith("branch "))?.slice(7).replace(/^refs\/heads\//, "") ?? null;
    out.push({ path, branch, main: out.length === 0, at: branch ? (when.get(branch) ?? 0) : 0 });
  }
  return out.sort((a, b) => b.main - a.main || b.at - a.at);
}

function spaceOf(path, all, on, spaceList, paneList) {
  const inside = (p, dir) => p === dir || p.startsWith(dir + "/");
  return spaceList.find((s) => (s.machine ?? null) === (on ?? null) && (() => {
    const at = place(s, paneList)?.replace(/\\/g, "/");
    if (!at || !inside(at, path)) return false;
    return !all.some((c) => c.path !== path && c.path.length > path.length && inside(at, c.path));
  })());
}

async function git(cwd, args, on, timeout) {
  const r = await exec("git", args, { cwd, on, ...(timeout === undefined ? {} : { timeout }) });
  return { ok: r.code === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? r.stdout ?? "").trim() };
}

async function modules(gitDir, config, on, out = [], parent = "") {
  const keys = await git(gitDir, ["--git-dir", gitDir, "config", ...config, "-z", "--get-regexp", "^submodule\\..*\\.path$"], on);
  if (!keys.ok) return out;
  for (const record of keys.out.split("\0").filter(Boolean)) {
    const at = record.indexOf("\n");
    const name = record.slice("submodule.".length, at - ".path".length);
    const dir = `${gitDir}/modules/${name}`;
    if (!(await git(gitDir, ["--git-dir", dir, "rev-parse", "--git-dir"], on)).ok) continue;
    const pinned = await git(gitDir, ["--git-dir", gitDir, "rev-parse", `HEAD:${record.slice(at + 1)}`], on);
    out.push({ name: parent + name, dir, pinned: pinned.ok ? pinned.out : "" });
    if ((await git(gitDir, ["--git-dir", dir, "cat-file", "-e", "HEAD:.gitmodules"], on)).ok) await modules(dir, ["--blob", "HEAD:.gitmodules"], on, out, `${parent + name}/`);
  }
  return out;
}

async function submodules(top, on) {
  const gitDir = await git(top, ["rev-parse", "--absolute-git-dir"], on);
  if (!gitDir.ok) throw new Error(gitDir.err || "git rev-parse failed.");
  const mods = await modules(gitDir.out, ["--file", `${top}/.gitmodules`], on);
  const unpushed = [];
  for (const m of mods) {
    const local = await git(gitDir.out, ["--git-dir", m.dir, "rev-list", "-n1", "--all", "--not", "--remotes", ...(m.pinned ? [m.pinned] : [])], on);
    if (!local.ok) throw new Error(local.err || `Couldn't check submodule ${m.name}.`);
    if (local.out) unpushed.push(m.name);
  }
  return { mods, unpushed };
}

async function repoOf(folder, on) {
  const top = await git(folder, ["rev-parse", "--show-toplevel"], on);
  const common = await git(folder, ["rev-parse", "--path-format=absolute", "--git-common-dir"], on);
  if (!top.ok || !common.ok) return null;
  const main = common.out.endsWith("/.git") ? common.out.slice(0, -5) : common.out;
  return { top: top.out, main, name: main.split("/").pop(), linked: main !== top.out };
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

export default class WorktreeZima extends View {
  init(_props, cx) {
    this.on = this.space()?.machine;
    this.clis = getAvailableClis(this.on);
    this.selectedCli = this.clis[0]?.key || "agy";
    this.userHome = this.on ? null : home();
    this.opening = props()?.action === "open";
    this.text = props()?.branch ?? "";
    this.list = undefined;
    this.at = 0;
    this.input = InputState.new({ value: this.text, placeholder: this.opening ? "Worktrees filtern…" : "Branch-Name eingeben (z.B. feat/xyz)…" });
    this.input.on("change", (_e, cx) => { this.text = this.input.value(); this.error = ""; this.at = 0; cx.notify(); });
    this.input.on("submit", (_e, cx) => {
      if (this.opening) {
        const sel = this.shown()[this.at];
        if (sel) this.open(sel);
        return;
      }
      this.go(cx);
    });
    this.inputFocused = true;
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
    if (props()?.action !== "remove") {
      this.input.focus();
      cx.timer.after(600, () => this.input.focus());
    }
    this.busy = false;
    this.error = "";
    this.repo = undefined;
    this.dirty = false;
    this.unpushed = [];
    this.handle = cx.focus_handle();
    if (props()?.action === "remove") this.handle.focus();
    cx.spawn(async (cx) => {
      try {
        if (this.on) {
          let result;
          try { result = await exec("sh", ["-c", 'printf %s "$HOME"'], { on: this.on }); } catch {}
          if (!result || result.code !== 0 || !result.stdout.trim()) result = await exec("powershell.exe", ["-NoProfile", "-Command", "[Console]::Write($HOME)"], { on: this.on });
          if (result.code !== 0 || !result.stdout.trim()) throw new Error("Could not find the remote home folder.");
          this.userHome = result.stdout.trim().replace(/\\/g, "/");
        }
        this.folder = props()?.folder || place(this.space()) || this.userHome;
        const repo = await repoOf(this.folder, this.on);
        if (repo && props().action === "remove") {
          this.dirty = (await git(repo.top, ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain"], this.on)).out !== "";
          this.unpushed = (await submodules(repo.top, this.on)).unpushed;
        }
        if (repo && this.opening) this.list = await checkouts(repo, this.on);
        this.repo = repo;
        this.handle.focus();
        if (props()?.action !== "remove" && repo) cx.timer.after(100, () => this.input.focus());
        cx.notify();
        if (props().branch) await this.work(cx);
      } catch (error) { this.repo = null; this.error = String(error); cx.notify(); }
    });
  }

  space() {
    const p = props() ?? {};
    return spaces().find((s) => s.id === p.space) ?? (p.folder ? { folder: p.folder, machine: p.machine ?? null, name: "" } : undefined);
  }

  selectedArgv() {
    const p = props() ?? {};
    if (p.argv) return p.argv;
    const cli = this.clis.find((c) => c.key === this.selectedCli);
    return cli && cli.key !== "shell" ? wrapWithPxpipe(cli.key, [cli.cmd, ...cli.args]) : undefined;
  }

  close() {
    closeOverlay(props()?.overlay);
  }

  go(cx) {
    if (this.opening) {
      const sel = this.shown()[this.at];
      if (sel) this.open(sel);
      return;
    }
    if (this.busy) return;
    if (!this.repo) return;
    cx.spawn(async (cx) => this.work(cx));
  }

  async work(cx) {
    if (this.busy || !this.repo) return;
    this.busy = true;
    this.error = "";
    cx.notify();
    try { this.error = props().action === "remove" ? await this.remove() : await this.create(); }
    catch (error) { this.error = String(error); }
    this.busy = false;
    if (!this.error) this.close();
    cx.notify();
  }

  async create() {
    const branch = this.text.trim();
    if (!branch) return "Bitte einen Branch-Namen eingeben.";
    const path = `${ROOT(this.userHome)}/${this.repo.name}/${slug(branch)}`;
    const exists = (await git(this.repo.main, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], this.on)).ok;
    const add = exists ? ["worktree", "add", path, branch] : ["worktree", "add", "-b", branch, path, "HEAD"];
    const r = await git(this.repo.top, add, this.on, 600_000);
    if (!r.ok) return r.err || "git worktree add failed.";
    const p = props() ?? {};
    const label = `Starte ${branch}…`;
    setShared("zima.launching", { label, startedAt: Date.now(), termCount: terminals().length });
    notify({ title: label, body: this.on ? `Auf ${this.on}` : "Terminal wird geöffnet…", level: "info", timeout: 3500 });
    run("space.new", { folder: path, machine: this.on, tab: p.tab, argv: this.selectedArgv() });
    return "";
  }

  shown() {
    const f = this.text.trim().toLowerCase();
    return (this.list ?? []).filter((c) => !f || `${c.branch ?? ""} ${c.path}`.toLowerCase().includes(f));
  }

  open(c) {
    if (!c || this.busy) return;
    this.busy = true;
    const argv = this.selectedArgv();
    const label = `Starte ${c.branch ?? "Worktree"}…`;
    setShared("zima.launching", { label, startedAt: Date.now(), termCount: terminals().length });
    notify({ title: label, body: this.on ? `Auf ${this.on}` : "Terminal wird geöffnet…", level: "info", timeout: 3500 });
    this.close();
    const s = spaceOf(c.path, this.list, this.on, spaces(), panes());
    if (s) {
      run("space.select", { id: s.id });
      if (argv) {
        const cli = this.clis.find((x) => x.key === this.selectedCli);
        run("tab.new", { name: cli?.name || "CLI", space: s.id, folder: c.path, argv });
      }
    } else {
      run("space.new", { folder: c.path, machine: this.on, argv });
    }
  }

  async remove() {
    const s = this.space();
    const status = await git(this.repo.top, ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain"], this.on);
    if (!status.ok) return status.err || "git status failed.";
    const { mods, unpushed } = await submodules(this.repo.top, this.on);
    const changed = (status.out && !this.dirty) || unpushed.some((name) => !this.unpushed.includes(name));
    this.dirty ||= status.out !== "";
    this.unpushed = [...new Set([...this.unpushed, ...unpushed])];
    if (changed) return "It changed since this opened. Enter again removes it anyway.";
    run("space.close", { id: s.id, confirmed: true });
    const force = this.dirty || mods.length > 0;
    const r = await git(this.repo.main, ["worktree", "remove", ...(force ? ["--force"] : []), this.repo.top], this.on, 600_000);
    return r.ok ? "" : r.err || "git worktree remove failed.";
  }

  key(e, cx) {
    if (e.key === "escape") return this.close();
    if (this.opening) {
      const n = this.shown().length;
      if (e.key === "enter") this.open(this.shown()[this.at]);
      else if ((e.key === "down" || e.key === "up") && n) this.at = (this.at + (e.key === "down" ? 1 : n - 1)) % n;
      else return;
      cx.stop_propagation();
      return cx.notify();
    }
    if (e.key === "enter" && props()?.action === "remove") return this.go(cx);
  }

  cliBar(t, label = "Mit CLI starten:") {
    return v_flex()
      .gap(6)
      .child(div().text_size(11.5).text_color(t.dim).child(label))
      .child(
        h_flex()
          .gap(6)
          .flex_wrap()
          .items_center()
          .children(
            this.clis.map((c) => {
              const active = this.selectedCli === c.key;
              return h_flex()
                .id(`wt-cli-${c.key}`)
                .h(26)
                .px(8)
                .gap(6)
                .rounded(6)
                .items_center()
                .cursor_pointer()
                .text_size(11.5)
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
                .child(div().text_size(11.5).child(c.name));
            })
          )
      );
  }

  renderOpen(t) {
    const r = this.repo;
    const rows = this.shown();
    const all = this.list ?? [];
    const spaceList = spaces();
    const paneList = panes();
    const row = (c, i) => {
      const on = i === this.at;
      const there = spaceOf(c.path, all, this.on, spaceList, paneList);
      return v_flex()
        .id(`wt-${i}`)
        .flex_none()
        .h(44)
        .px(10)
        .justify_center()
        .rounded(7)
        .cursor_pointer()
        .when(on, (el) => el.bg(t.selected))
        .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click(() => this.open(c))
        .child(
          h_flex()
            .gap(8)
            .items_center()
            .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(c.branch ?? "detached"))
            .when(c.main, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child("Haupt-Checkout")))
            .when(Boolean(there), (el) => el.child(div().flex_none().text_size(11).text_color(t.accent).child("offen")))
            .when(!there && c.at > 0, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(ago(c.at))))
            .when(on, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child("↵"))),
        )
        .child(div().truncate().text_size(11.5).text_color(t.dim).child(tilde(c.path, this.userHome ?? "")));
    };
    const count = rows.length === all.length ? `${all.length} Checkouts` : `${rows.length}/${all.length} Checkouts`;
    return v_flex()
      .id("worktree")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .child(h_flex().child(div().flex_1().font_semibold().text_color(t.foreground).child(`Worktree öffnen${r ? ` von ${r.name}` : ""}`)).child(div().text_size(11).text_color(t.dim).child(r ? count : "")))
      .when(r === undefined || (r && this.list === undefined), (el) => el.child(div().text_color(t.muted).child("…")))
      .when(r === null, (el) => el.child(div().text_color(t.muted).child(`${this.folder ? tilde(this.folder, this.userHome ?? "") : "Dieser Ordner"}: Kein Git-Repository.`)))
      .when(Boolean(r && this.list), (el) =>
        el
          .child(Input.new(this.input).h(32).px(10).items_center().rounded(6).border(1).border_color(this.inputFocused ? t.accent : t.input).bg(t.background).text_color(t.foreground))
          .child(this.cliBar(t, "Mit CLI öffnen:"))
          .child(
            div()
              .relative()
              .flex_1()
              .min_h(0)
              .child(
                v_flex()
                  .id("wt-list")
                  .size_full()
                  .overflow_y_scroll()
                  .children(rows.map(row))
                  .when(rows.length === 0, (el) => el.child(div().p(10).text_color(t.dim).child("Keine passenden Worktrees."))),
              )
              .child(Scrollbar.vertical("wt-list").absolute().inset_0()),
          ),
      )
      .child(h_flex().justify_end().text_size(11).text_color(t.dim).child("↑↓ wählen · Klick oder ↵ öffnen · Esc schließen"));
  }

  render(cx) {
    const t = theme();
    if (this.opening) return this.renderOpen(t);
    const remove = props()?.action === "remove";
    const s = this.space();
    const r = this.repo;
    const activeCliName = this.clis.find((c) => c.key === this.selectedCli)?.name || "AGY";
    const title = remove ? `Worktree entfernen${s?.name ? ` (${s.name})` : ""}?` : `Neuer Worktree${r ? ` von ${r.name}` : ""}`;
    const detail =
      r === undefined
        ? "…"
        : r === null
          ? `${this.folder ? tilde(this.folder, this.userHome) : "Dieser Ordner"}: Kein Git-Repository.`
          : remove
            ? !r.linked
              ? "Dies ist der Haupt-Checkout des Repositories, kein Worktree."
              : `Schließt den Space und löscht ${tilde(r.top, this.userHome)}. Der Branch bleibt.`
            : `Neuer Worktree in ${tilde(ROOT(this.userHome), this.userHome)}/${r.name}/ wird erstellt und direkt mit ${activeCliName} gestartet.`;
    const blocked = !r || (remove && !r.linked);
    return v_flex()
      .id("worktree")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .child(div().font_semibold().text_color(t.foreground).child(title))
      .child(div().text_size(12).text_color(t.muted).child(detail))
      .when(remove && this.dirty, (el) => el.child(div().text_color(t.blocked).child("Es gibt nicht committete Änderungen: sie gehen verloren.")))
      .when(remove && this.unpushed.length > 0, (el) => el.child(div().text_color(t.blocked).child(`Submodule ${this.unpushed.join(", ")} haben nicht gepushte Commits: sie gehen verloren.`)))
      .when(!remove && !blocked, (el) =>
        el
          .child(
            Input.new(this.input)
              .h(32)
              .px(10)
              .items_center()
              .rounded(6)
              .border(1)
              .border_color(this.inputFocused ? t.accent : t.input)
              .bg(t.background)
              .text_color(t.foreground),
          )
          .child(this.cliBar(t, "Mit CLI im neuen Worktree starten:")),
      )
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(this.error)))
      .child(div().flex_1())
      .child(
        h_flex()
          .items_center()
          .justify_between()
          .pt(6)
          .border_t_1()
          .border_color(t.border)
          .child(
            h_flex()
              .text_size(11)
              .text_color(t.dim)
              .gap(6)
              .when(this.busy, (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
              .child(this.busy ? (remove ? "Wird entfernt…" : "Wird erstellt…") : blocked ? "Esc zum Schließen" : remove ? "↵ entfernen · Esc abbrechen" : "↵ erstellen · Esc abbrechen"),
          )
          .when(!remove && !blocked, (el) =>
            el.child(
              h_flex()
                .id("btn-wt-create")
                .h(28)
                .px(12)
                .rounded(6)
                .bg(t.accent)
                .text_color(t.background)
                .items_center()
                .cursor_pointer()
                .font_semibold()
                .text_size(12)
                .hover((s) => s.opacity(0.9))
                .on_click((_e, cx) => this.go(cx))
                .child("Erstellen & starten"),
            ),
          ),
      );
  }
}
