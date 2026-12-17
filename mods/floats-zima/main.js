// Tool windows toggled by command: transient tools start fresh each time, kept ones hide and keep running.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { closeOverlay, exec, focused, hc, home, nextCommand, notify, openOverlay, props, run, setShared, shared, spaces, terminals, theme } from "herdr";

const OPEN = "floats.open";
const KEPT = "floats.kept";
const TITLE_BAR = 28;

function floats() {
  return {
    lazygit: { title: "Lazygit", argv: ["lazygit"], repo: true, kept: false },
    htop: { title: "htop", argv: ["htop"], kept: false },
    scratch: { title: "Scratch shell", shell: true, pane: true, kept: true },
  };
}

function record(key) {
  return shared(key) ?? {};
}

// The floats block spans the work area, so its width is the window minus the
// sidebars. agent-usage and chrome-zima read it (shared "work.width") to tell
// a small window from a wide one; the panel alone can't tell.
let lastWorkW = null;
function reportWorkWidth(w) {
  if (lastWorkW !== null && Math.abs(w - lastWorkW) <= 4) return;
  lastWorkW = w;
  setShared("work.width", Math.round(w));
}

function patch(key, name, value) {
  const next = { ...record(key) };
  if (value == null) delete next[name];
  else next[name] = value;
  setShared(key, next);
}

function alive(address) {
  return Boolean(address) && terminals().some((t) => t.address === address && t.state !== "exited");
}

async function workingFolder(machine) {
  const dir = focused()?.cwd ?? null;
  if (!dir) return { dir: null, root: null };
  const git = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: dir, on: machine }).catch(() => null);
  return { dir, root: git?.code === 0 ? git.stdout.trim() : null };
}

// An interactive shell for the scratch float: zsh if there, else bash, else sh.
async function shellArgv(machine) {
  for (const sh of ["zsh", "bash", "sh"]) {
    const r = await exec("sh", ["-c", `command -v ${sh}`], { on: machine }).catch(() => null);
    if (r?.code === 0) return [sh];
  }
  return ["sh"];
}

async function start(float, target) {
  const space = spaces().find((s) => s.id === focused()?.space);
  const machine = space?.machine ?? null;
  const { dir, root } = await workingFolder(machine);
  if (float.repo && !root) {
    notify({ title: `${float.title} needs a git repository`, body: dir ?? "No focused folder", level: "warning" });
    return null;
  }
  const argv = float.shell ? await shellArgv(machine) : float.argv;
  const args = ["run", "--bg", "--json", "--no-parent", "--no-notify", "--rm", "--cwd", (float.pane ? dir : root ?? dir) ?? home()];
  if (machine) args.push("--on", machine);
  const result = await hc([...args, "--", ...argv, ...(target ? [target] : [])]);
  if (result.code !== 0) {
    const err = (result.stderr ?? "").trim();
    const missing = /not found|No such file|command not found|ENOENT|executable/i.test(err);
    notify({
      title: missing ? `${float.title} isn't installed` : `${float.title} didn't start`,
      body: missing ? `Install ${argv[0]} on ${machine ?? "this computer"}.` : err,
      level: "error",
    });
    return null;
  }
  try {
    return JSON.parse(result.stdout).address ?? null;
  } catch {
    notify({ title: `${float.title} didn't start`, body: "Unexpected response from hc.", level: "error" });
    return null;
  }
}

function show(name, terminal) {
  const overlay = openOverlay({
    kind: "dialog",
    key: `float-${name}`,
    width: 0.8,
    height: 0.8,
    layout: {
      type: "column",
      children: [
        { type: "block", size: { px: TITLE_BAR }, content: { mod: "floats-zima", props: { float: name, terminal } } },
        { type: "block", content: { terminal } },
      ],
    },
  });
  patch(OPEN, name, { overlay, terminal });
}

function hide(name) {
  const open = record(OPEN)[name];
  if (!open || !alive(open.terminal)) return false;
  closeOverlay(open.overlay);
  patch(OPEN, name, null);
  return true;
}

async function toggle(name) {
  const float = floats()[name];
  if (!float || hide(name)) return;
  const kept = record(KEPT)[name];
  const terminal = float.kept && alive(kept) ? kept : await start(float);
  if (!terminal) return;
  if (float.kept) patch(KEPT, name, terminal);
  show(name, terminal);
}

export default class Floats extends View {
  init(_props, cx) {
    if (props()?.float) return;
    cx.spawn(async () => {
      for (;;) {
        await toggle(await nextCommand());
      }
    });
  }

  async close() {
    const { float: name, terminal } = props() ?? {};
    if (!name) return;
    if (record(OPEN)[name]?.terminal === terminal) patch(OPEN, name, null);
    if (!floats()[name]?.kept) run("terminal.kill", { terminal });
  }

  render() {
    const t = theme();
    const name = props()?.float;
    // No float open: still render one measuring root (the block is 0px high,
    // but its width is the work area's).
    if (!name) return div().size_full().on_size_change((size) => reportWorkWidth(size.width));
    return h_flex()
      .size_full()
      .pl(12)
      .pr(4)
      .items_center()
      .justify_between()
      .bg(t.chrome)
      .text_size(12)
      .text_color(t.muted)
      .child(div().truncate().child(floats()[name]?.title ?? name))
      .child(
        div()
          .id("float-close")
          .size(20)
          .flex()
          .items_center()
          .justify_center()
          .rounded(4)
          .text_color(t.dim)
          .tooltip("Close")
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => toggle(name))
          .child(svg("mods/pane/close.svg").size(14)),
      );
  }
}
