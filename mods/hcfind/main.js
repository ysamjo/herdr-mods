// Find in all terminals: every terminal herdr knows, live and finished, in its screen
// and scrollback. Replaces the per-terminal find bar (Cmd+F -> "mod.open:hcfind").
// Type at least two letters, ↑/↓ to pick, Enter shows that terminal, Esc closes.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { terminals, spaces, run, hc, theme, props, closeOverlay } from "herdr";

const HISTORY_LINES = "800";
const PER_TERMINAL = 4;
const MAX_HITS = 200;
const WORKERS = 4;
const CACHE_MS = 60_000;

// Reading 40 terminals means 40 `hc` calls; keep them between overlay openings.
const cache = { at: 0, sources: null, texts: {} };

export default class HcFind extends View {
  init(_props, cx) {
    this.query = "";
    this.hits = [];
    this.loading = false;
    this.progress = "";
    this.at = 0;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.input = InputState.new({ placeholder: "Search all terminals, live and finished…" });
    this.input.on("change", (_e, cx) => {
      this.query = this.input.value();
      this.search(cx);
    });
    this.input.on("submit", (_e, cx) => this.go(this.hits[this.at], cx));
    this.input.focus();
    cx.timer.after(400, () => this.input.focus());
    cx.spawn(async (cx) => {
      if (Date.now() - cache.at > CACHE_MS) await this.loadSources(cx);
      // A query typed while the terminals were still loading ran against an
      // empty cache and stayed at "0 hits" — search again once data is in.
      if (this.query.trim().length >= 2) this.runSearch(this.query, cx);
      cx.notify();
    });
  }

  close() {
    closeOverlay(props().overlay);
  }

  go(hit) {
    if (!hit) return;
    this.close();
    if (hit.state !== "finished") {
      run("terminal.show", { terminal: hit.address });
      return;
    }
    // terminal.show renders nothing for a finished terminal (it has no live
    // pane): open its scrollback in a new tab on its own machine instead —
    // `hc read` there, then a shell, so the text stays scrollable.
    const slash = hit.address.indexOf("/");
    const machine = slash >= 0 ? hit.address.slice(0, slash) : null;
    const bare = slash >= 0 ? hit.address.slice(slash + 1) : hit.address;
    const cmd = `hcbin=$(command -v hc || echo "$HOME/.local/bin/hc"); "$hcbin" read '${bare}' --lines ${HISTORY_LINES}; echo '--- Ende der Session ${bare} ---'; exec sh`;
    const argv = ["sh", "-c", cmd];
    const folder = hit.cwd ? { folder: hit.cwd } : {};
    const space = spaces().find((s) => (s.machine ?? null) === machine);
    if (space) {
      run("tab.new", { name: `${bare} (finished)`, space: space.id, ...folder, argv });
    } else {
      run("space.new", { name: `Session ${bare}`, machine: machine ?? "", tab: `${bare} (finished)`, ...folder, argv });
    }
  }

  async loadSources(cx) {
    this.loading = true;
    this.progress = "reading terminals…";
    cx.notify();
    const sources = [];
    try {
      const r = await hc(["ls", "--all", "--json"]);
      if (r.code === 0) {
        for (const t of JSON.parse(r.stdout).terminals ?? []) {
          sources.push({ address: t.address, agent: t.agent ?? "sh", where: t.where ?? "", state: t.state ?? "" });
        }
      }
    } catch {}
    const cwdOf = new Map(terminals().map((t) => [t.address, t.cwd]));
    for (const s of sources) s.cwd = cwdOf.get(s.address) ?? "";
    // Live first, then finished.
    sources.sort((a, b) => (a.state === "live" ? 0 : 1) - (b.state === "live" ? 0 : 1));

    const queue = [...sources];
    const texts = {};
    let done = 0;
    // Publish partial results as they arrive (live terminals first, finished
    // ones after): a query typed during loading already finds the terminals
    // read so far instead of only appearing once every read has finished.
    cache.sources = sources;
    cache.texts = texts;
    const worker = async () => {
      while (queue.length) {
        const s = queue.shift();
        try {
          const r = await hc(["read", s.address, "--lines", HISTORY_LINES]);
          if (r.code === 0) texts[s.address] = r.stdout ?? "";
        } catch {}
        done += 1;
        this.progress = `reading terminals… ${done}/${sources.length}`;
        if (this.query.trim().length >= 2) this.runSearch(this.query, cx);
        cx.notify();
      }
    };
    await Promise.all(Array.from({ length: Math.min(WORKERS, sources.length) }, worker));
    cache.at = Date.now();
    cache.sources = sources;
    cache.texts = texts;
    this.loading = false;
    this.progress = "";
    cx.notify();
  }

  search(cx) {
    const mine = (this.pending ?? 0) + 1;
    this.pending = mine;
    cx.timer.after(160, () => {
      if (mine === this.pending) this.runSearch(this.query, cx);
    });
    cx.notify();
  }

  runSearch(raw, cx) {
    const q = raw.trim().toLowerCase();
    if (q.length < 2) {
      this.hits = [];
      cx.notify();
      return;
    }
    const hits = [];
    for (const s of cache.sources ?? []) {
      const text = cache.texts[s.address];
      if (!text) continue;
      const lines = text.split("\n");
      let found = 0;
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i].toLowerCase().includes(q)) continue;
        hits.push({ ...s, line: i + 1, text: lines[i].trim().slice(0, 260) });
        if (++found >= PER_TERMINAL || hits.length >= MAX_HITS) break;
      }
      if (hits.length >= MAX_HITS) break;
    }
    this.hits = hits;
    this.at = 0;
    cx.notify();
  }

  row(hit, i, t) {
    const on = i === this.at;
    return v_flex()
      .id(`hcfind-${i}`)
      .w_full()
      .px(8)
      .py(4)
      .gap(2)
      .rounded(6)
      .cursor_pointer()
      .when(on, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .on_click(() => this.go(hit))
      .child(
        h_flex().w_full().gap(8).items_center().text_size(11).text_color(t.dim)
          .child(div().flex_none().child(hit.address.replace(/^.*\//, "")))
          .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(`${hit.agent} · ${hit.where}${hit.state === "finished" ? " · finished" : ""}`))
          .child(div().flex_none().child(`L${hit.line}`)),
      )
      .child(div().w_full().truncate().text_size(12).text_color(on ? t.foreground : t.muted).child(hit.text));
  }

  render() {
    const t = theme();
    const count = cache.sources?.length ?? 0;
    const status = this.loading
      ? this.progress || "reading terminals…"
      : this.query.trim().length < 2
        ? `${count} terminals`
        : `${this.hits.length} hits`;
    return v_flex()
      .id("hcfind")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(14)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key;
        if (k === "escape") return this.close();
        if (k === "down") this.at = Math.min(this.hits.length - 1, this.at + 1);
        else if (k === "up") this.at = Math.max(0, this.at - 1);
        else if (k === "enter") return this.go(this.hits[this.at]);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(
        h_flex().items_center().gap(8)
          .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Find in all terminals"))
          .child(div().text_size(11).text_color(t.dim).child(status))
          .child(div().id("hcfind-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.close()).child("Esc")),
      )
      .child(
        h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
          .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)),
      )
      .child(
        v_flex().w_full().flex_1().min_h(0).overflow_y_scrollbar()
          .children(this.hits.map((h, i) => this.row(h, i, t)))
          .when(this.hits.length === 0, (el) =>
            el.child(div().px(10).py(8).text_size(12).text_color(t.dim)
              .child(this.loading ? this.progress || "Reading the terminals…" : this.query.trim().length < 2 ? "Type at least two letters." : "No matches in any terminal."))),
      );
  }
}
