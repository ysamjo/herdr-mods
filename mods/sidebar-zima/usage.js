// Usage for herdr-app: one headless card in the right sidebar, under the
// Git changes panel. No panel heading — the sections start straight with
// the account rows. Top: Antigravity (AGY) quota for both AGY accounts on
// zima-orca. Below a divider: Cloudflare free-plan usage per account.
// Last: Freebuff (nur Tagespool in Stunden als X/Y) aus
// scripts/freebuff-usage, Freepi (free-pi-cli: Credits heute, Bonus,
// Premium) aus scripts/freepi-usage und OpenCode (Go-Fenster oder Free-Model-
// Anfragen heute) aus scripts/opencode-usage auf zima-orca.
// One 22px row per window/metric — tag, a 6px colour bar, percent and a
// right-hand detail (relative reset for AGY, raw value/cap for Cloudflare).
// Each Cloudflare account header shows when the daily caps reset (next 00:00
// UTC); the R2 monthly rows carry their own reset (first of next month).
// One footer with the refresh time and a Refresh button (key `r` while
// focused); it refreshes both data sources.
//
// AGY numbers come from `agy-usage` (scripts/agy-usage in this repo,
// installed at /config/.local/bin/agy-usage on zima-orca): per account HOME
// it runs `agy --print /usage` and reports Gemini and Claude/GPT, 5h and
// weekly percent left plus the reset time. Accounts are the AGY HOMEs
// /config and /config/.agy-account<nr>; the active one is marked.
//
// Cloudflare numbers come from `cf-usage` (scripts/cf-usage in this repo,
// installed at /config/.local/bin/cf-usage on zima-orca): one GraphQL call
// per account against the Analytics API, caps checked here; accounts live
// in /config/.cloudflare-usage.json, tokens never in this repo.
//
// Colour bands follow what is left: AGY green while at least half remains,
// yellow below that, red when almost out; Cloudflare is the mirror (percent
// used). Freebuff, Freepi und OpenCode folgen dem gleichen Massstab wie AGY
// (Rest in Prozent; OpenCode Free zeigt Anfragen ohne Prozent, weil das
// Tageslimit nicht veroeffentlicht ist). Data refreshes every 5 minutes (AGY,
// Freebuff, Freepi, OpenCode) and 10 minutes (Cloudflare) and on demand.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, exec, checking, settings, run, layout, shared, setShared } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Below this width the window squeezes the panel column: fold it to a rail
// that just lists every percent value (no hover-expand). The work-area
// width (reported by auto-adopt as shared "work.width") decides whether
// the window is small: the panel alone can stay above its old 340px limit
// while the window is already small, and a folded panel is only RAIL_PX
// wide, so its own width says nothing once folded.
const COLLAPSE_BELOW = 340;
const WORK_NARROW = 1200;
const RAIL_PX = 48;
const DEFAULT_PANEL_PX = 368;

const AGY = "/config/.local/bin/agy-usage";
const CF = "/config/.local/bin/cf-usage";
const FB = "/config/.local/bin/freebuff-usage";
const FP = "/config/.local/bin/freepi-usage";
const OC = "/config/.local/bin/opencode-usage";
const AGY_REFRESH = 5 * 60 * 1000;
const CF_REFRESH = 10 * 60 * 1000;
const FB_REFRESH = 5 * 60 * 1000;
const FP_REFRESH = 5 * 60 * 1000;
const OC_REFRESH = 5 * 60 * 1000;
const OC_TAG = { rolling: "OC 5H", weekly: "OC WO", monthly: "OC MO", free: "OC TAG" };
const OC_RAIL_TAG = { rolling: "5H", weekly: "WO", monthly: "MO", free: "TAG" };

// --- AGY -------------------------------------------------------------------

// Display order: Gemini first, then Claude/GPT; the short 5h window first.
const FAMILY_ORDER = { Gemini: 0, "Claude/GPT": 1 };
const WINDOW_ORDER = { "5h": 0, Woche: 1 };
const TAG = {
  Gemini: { "5h": "GEM 5H", Woche: "GEM WO" },
  "Claude/GPT": { "5h": "CG 5H", Woche: "CG WO" },
};

// CG 5H erscheint nicht mehr: das 5h-Fenster von Claude/GPT ist im Alltag nie
// der Engpass, die Zeile hat die Karte nur laenger gemacht.
const HIDDEN_WINDOWS = new Set(["Claude/GPT 5h"]);
const visibleWindow = (w) => !HIDDEN_WINDOWS.has(`${w.family} ${w.window}`);

// Band by percent left: green >= 50% left, yellow >= 20%, red below.
const bandOfLeft = (left) => (left >= 50 ? "ansi2" : left >= 20 ? "ansi3" : "ansi1");

// Freebucks: 5 = 1 Stunde. 105 Freebucks -> "21:00".
function fbClock(v) {
  const mins = Math.max(0, Math.round(num(v) * 12));
  return `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, "0")}`;
}
const leftPct = (left, limit) =>
  (limit > 0 ? Math.max(0, Math.min(100, (left / limit) * 100)) : 0);

// "in 3h" / "in 2d" / "in 12m" from the reset ISO time; "-" when unknown.
function resetIn(iso, now) {
  if (!iso) return "-";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "-";
  const mins = Math.round((t - now) / 60000);
  if (mins <= 0) return "faellig";
  if (mins < 60) return `in ${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `in ${hours}h`;
  return `in ${Math.round(hours / 24)}d`;
}

// --- Cloudflare ------------------------------------------------------------

// Next 00:00 UTC (daily caps) resp. first of the next month (R2), as ISO.
const utcDayReset = (now) => {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).toISOString();
};
const utcMonthReset = (now) => {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString();
};

// Daily caps of the Workers Free plan; a paid plan moves them, the percentages
// stay the honest reading of "how much of my free budget is gone today".
const CAPS = {
  workers: 100000,
  neurons: 10000,
  kvRead: 100000,
  kvWrite: 1000,
  d1Read: 5000000,
  d1Write: 100000,
  doRequests: 100000,
  queueOps: 10000,
};
const LABEL = {
  workers: "W", neurons: "AI", kvRead: "KVr", kvWrite: "KVw",
  d1Read: "D1r", d1Write: "D1w", doRequests: "DO", queueOps: "Q",
};
// What a paid-plan month adds on top: shown as its own rows under the account.
const MONTHLY = { r2Requests: 1000000, r2StoredBytes: 10 * 1024 ** 3 };
const MONTHLY_LABEL = { r2Requests: "R2 ops", r2StoredBytes: "R2 stored" };

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

// 837721 -> "838k", 12345678 -> "12.3M", 42 -> "42".
function short(v) {
  if (v >= 1e9) return `${(v / 1e9).toFixed(1)}G`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M`;
  if (v >= 1e4) return `${Math.round(v / 1e3)}k`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return String(Math.round(v));
}

const pct = (v, cap) => (cap > 0 ? Math.min(999, (v / cap) * 100) : 0);

// The metrics that matter for that account today: most-used first, at most 4.
function top(day) {
  return Object.keys(CAPS)
    .map((k) => ({ key: k, value: num(day?.[k]), pct: pct(num(day?.[k]), CAPS[k]) }))
    .filter((m) => m.value > 0)
    .sort((a, b) => b.pct - a.pct)
    .slice(0, 4);
}

// Band by percent used: green while plenty is left, yellow below half, red
// when almost out.
const bandOfUsed = (usedPct) => (usedPct <= 50 ? "ansi2" : usedPct <= 80 ? "ansi3" : "ansi1");

// --- shared ----------------------------------------------------------------

const clock = (ms) => new Date(ms).toTimeString().slice(0, 5);
const monoFont = () => settings().font_family ?? "JetBrains Mono";
const bar = (t, band, fillPct) =>
  div().flex_1().min_w(0).h(6).rounded(3).bg(band + "26")
    .child(div().h_full().rounded(3).bg(band)
      .w(`${Math.round(Math.max(0, Math.min(1, fillPct / 100)) * 1000) / 10}%`));

export default class Usage extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.agyAccounts = [];
    this.cfAccounts = [];
    this.fbAccounts = [];
    this.fpAccounts = [];
    this.ocAccounts = [];
    this.agyError = null;
    this.cfError = null;
    this.fbError = null;
    this.fpError = null;
    this.ocError = null;
    this.agyBusy = false;
    this.cfBusy = false;
    this.fbBusy = false;
    this.fpBusy = false;
    this.ocBusy = false;
    this.agyUpdatedAt = null;
    this.cfUpdatedAt = null;
    this.fbUpdatedAt = null;
    this.fpUpdatedAt = null;
    this.ocUpdatedAt = null;
    this.autoCollapsed = false;
    this.lastFullW = null;
    this.lastW = null;
    if (checking()) return;
    this.refreshAgy(cx);
    this.refreshCf(cx);
    this.refreshFb(cx);
    this.refreshFp(cx);
    this.refreshOc(cx);
    cx.timer.every(AGY_REFRESH, (cx) => this.refreshAgy(cx));
    cx.timer.every(CF_REFRESH, (cx) => this.refreshCf(cx));
    cx.timer.every(FB_REFRESH, (cx) => this.refreshFb(cx));
    cx.timer.every(FP_REFRESH, (cx) => this.refreshFp(cx));
    cx.timer.every(OC_REFRESH, (cx) => this.refreshOc(cx));
    // Re-check the work-area width: auto-adopt may report it after this
    // view's first size change (small window at app start).
    cx.timer.every(1000, () => { if (this.lastW != null) this.measure(this.lastW); });
  }

  // One remote call each; keeps the last good numbers on failure and says so.
  async load(cx, cmd, busyKey, apply) {
    if (this[busyKey]) return;
    this[busyKey] = true;
    try {
      // Long timeout: agy --print /usage per account and the Cloudflare
      // GraphQL calls (up to three POSTs) can both outlast the 30s default.
      const res = await exec("sh", ["-c", cmd], { on: "zima-orca", timeout: 120000 }).catch(() => null);
      const out = (res?.stdout ?? "").trim();
      if (!out) {
        apply(null, res?.stderr?.trim()?.split("\n").pop() || `${cmd} ohne Ausgabe`);
      } else {
        const parsed = JSON.parse(out);
        apply(Array.isArray(parsed) ? parsed : [], null);
      }
    } catch (e) {
      apply(null, String(e?.message ?? e).slice(0, 120));
    } finally {
      this[busyKey] = false;
      cx.notify();
    }
  }

  refreshAgy(cx) {
    return this.load(cx, AGY, "agyBusy", (accounts, error) => {
      if (accounts) { this.agyAccounts = accounts; this.agyUpdatedAt = Date.now(); }
      this.agyError = error;
    });
  }

  refreshCf(cx) {
    return this.load(cx, CF, "cfBusy", (accounts, error) => {
      if (accounts) { this.cfAccounts = accounts; this.cfUpdatedAt = Date.now(); }
      this.cfError = error;
    });
  }

  refreshFb(cx) {
    return this.load(cx, FB, "fbBusy", (accounts, error) => {
      if (accounts) { this.fbAccounts = accounts; this.fbUpdatedAt = Date.now(); }
      this.fbError = error;
    });
  }

  refreshFp(cx) {
    return this.load(cx, FP, "fpBusy", (accounts, error) => {
      if (accounts) { this.fpAccounts = accounts; this.fpUpdatedAt = Date.now(); }
      this.fpError = error;
    });
  }

  refreshOc(cx) {
    return this.load(cx, OC, "ocBusy", (accounts, error) => {
      if (accounts) { this.ocAccounts = accounts; this.ocUpdatedAt = Date.now(); }
      this.ocError = error;
    });
  }

  refreshAll(cx) {
    this.refreshAgy(cx);
    this.refreshCf(cx);
    this.refreshFb(cx);
    this.refreshFp(cx);
    this.refreshOc(cx);
  }

  get busy() {
    return this.agyBusy || this.cfBusy || this.fbBusy || this.fpBusy || this.ocBusy;
  }

  // One 22px row per AGY window: tag, bar of what is left, percent left, reset.
  agyRow(t, w, now) {
    const left = typeof w.leftPercent === "number" ? w.leftPercent : 0;
    const band = t[bandOfLeft(left)];
    const tag = TAG[w.family]?.[w.window] ?? `${w.family} ${w.window}`;
    return h_flex().h(22).gap(8).items_center()
      .child(div().w(46).flex_none().font_family(monoFont()).text_size(11.5).text_color(t.muted).child(tag))
      .child(bar(t, band, left))
      .child(div().w(56).flex_none().text_right().text_size(12).text_color(band).child(`${Math.round(left)}% left`))
      .child(div().w(54).flex_none().text_right().text_size(11.5).text_color(t.dim).child(resetIn(w.resetAt, now)));
  }

  agyAccount(t, account, index, now) {
    const wins = [...(account.windows ?? [])].filter(visibleWindow).sort((a, b) =>
      ((FAMILY_ORDER[a.family] ?? 9) - (FAMILY_ORDER[b.family] ?? 9)) ||
      ((WINDOW_ORDER[a.window] ?? 9) - (WINDOW_ORDER[b.window] ?? 9)));
    return v_flex().id(`agy-${account.home ?? index}`).px(14).pt(6).pb(10)
      .when(index > 0, (el) => el.border_t(1).border_color(t.border))
      .child(h_flex().h(34).gap(9).items_center()
        .child(svg("icons/antigravity.svg").size(16).flex_none().text_color(t.muted))
        .child(div().font_semibold().child(account.name ?? "Konto"))
        .when(Boolean(account.current), (el) => el.child(div().px(5).py(1).rounded(4).border_1().border_color(t.border)
          .text_size(10).text_color(t.ansi2).child("aktiv")))
        .child(div().flex_1())
        .child(div().text_size(11).text_color(t.dim).max_w(180).truncate().child(account.home ?? "")))
      .children(wins.map((w) => this.agyRow(t, w, now)))
      .when(wins.length === 0, (el) => el.child(div().py(3).text_size(12).text_color(t.dim)
        .child(account.error || "Keine Daten (agy /usage leer).")));
  }

  // One 22px row per Cloudflare metric: tag, bar, percent used, value/cap.
  cfRow(t, m) {
    const band = t[bandOfUsed(m.pct)];
    const used = m.pct >= 10 ? `${Math.round(m.pct)}% used` : `${m.pct.toFixed(1)}% used`;
    return h_flex().h(22).gap(8).items_center()
      .child(div().w(30).flex_none().font_family(monoFont()).text_size(11.5).text_color(t.muted).child(LABEL[m.key]))
      .child(bar(t, band, m.pct))
      .child(div().w(58).flex_none().text_right().text_size(12).text_color(band).child(used))
      .child(div().w(86).flex_none().text_right().text_size(11.5).text_color(t.dim)
        .child(`${short(m.value)} / ${short(CAPS[m.key])}`));
  }

  cfAccount(t, account, index, now) {
    const rows = top(account.today);
    const worst = rows[0]?.pct ?? 0;
    const reset = resetIn(utcDayReset(now), now);
    return v_flex().id(`cf-${account.accountId}`).px(14).pt(6).pb(10)
      .when(index > 0, (el) => el.border_t(1).border_color(t.border))
      .child(h_flex().h(34).gap(9).items_center()
        .child(svg("mods/sidebar-zima/cloudflare.svg").size(16).flex_none().text_color(t.foreground))
        .child(div().font_semibold().child(account.name))
        .when(worst >= 90, (el) => el.child(div().text_size(11.5).text_color(t.ansi1).child("⚠ fast leer")))
        .child(div().flex_1())
        .child(div().text_size(11).text_color(t.dim).max_w(240).truncate()
          .child(`Free plan · Reset ${reset} (UTC)`)))
      .children(rows.map((m) => this.cfRow(t, m)))
      .when(rows.length === 0, (el) => el.child(div().py(3).text_size(12).text_color(t.dim)
        .child("Heute noch nichts verbraucht.")))
      .children(Object.keys(MONTHLY)
        .filter((k) => num(account.month?.[k]) > 0)
        .map((k) => h_flex().h(22).gap(8).items_center().text_size(11.5).text_color(t.dim)
          .child(div().w(30).flex_none())
          .child(div().flex_1().truncate()
            .child(`${MONTHLY_LABEL[k]} (Monat): ${short(num(account.month[k]))} · Reset ${resetIn(utcMonthReset(now), now)}`))));
  }

  // Freebuff: nur der Tagespool in Stunden als X/Y.
  fbRow(t, left, valueText, detail) {
    const band = t[bandOfLeft(left)];
    return h_flex().h(22).gap(8).items_center()
      .child(bar(t, band, left))
      .child(div().w(86).flex_none().text_right().text_size(12).text_color(band).child(valueText))
      .child(div().w(54).flex_none().text_right().text_size(11.5).text_color(t.dim).child(detail));
  }

  fbAccount(t, account, index, now) {
    const day = account.daily ?? {};
    const dayLimit = num(day.limit);
    const dayLeft = num(day.remaining);
    const dayPct = leftPct(dayLeft, dayLimit);
    return v_flex().id(`fb-${index}`).px(14).pt(6).pb(10)
      .when(index > 0, (el) => el.border_t(1).border_color(t.border))
      .child(h_flex().h(34).gap(9).items_center()
        .child(div().font_semibold().child(account.name ?? "Freebuff"))
        .when(account.tier === "limited", (el) => el.child(div().px(5).py(1).rounded(4).border_1().border_color(t.border)
          .text_size(10).text_color(t.ansi3).child("limited")))
        .child(div().flex_1())
        .child(div().text_size(11).text_color(t.dim).max_w(180).truncate().child(account.email ?? "")))
      .when(dayLimit > 0, (el) => el.child(this.fbRow(t, dayPct,
        `${fbClock(dayLeft)}/${fbClock(dayLimit)}`, resetIn(day.resetAt, now))))
      .when(dayLimit <= 0, (el) => el.child(div().py(3).text_size(12).text_color(t.dim)
        .child(account.error || "Keine Daten (Freebuff-API leer).")));
  }

  // Freepi (free-pi-cli): Credits heute, Bonus-Wallet und Premium.
  fpAccount(t, account, index, now) {
    const day = account.daily ?? {};
    const dayLimit = num(day.limit);
    const dayLeft = num(day.remaining);
    const dayPct = leftPct(dayLeft, dayLimit);
    const bonus = num(account.bonusWallet) || num(account.bonus);
    const premium = num(account.premium);
    const hasData = dayLimit > 0;
    return v_flex().id(`fp-${index}`).px(14).pt(6).pb(10)
      .when(index > 0, (el) => el.border_t(1).border_color(t.border))
      .child(h_flex().h(34).gap(9).items_center()
        .child(svg("icons/pi.svg").size(16).flex_none().text_color(t.muted))
        .child(div().font_semibold().child("Freepi"))
        .when(Boolean(account.lane) && account.lane !== "standard", (el) => el.child(div().px(5).py(1).rounded(4).border_1().border_color(t.border)
          .text_size(10).text_color(t.ansi3).child(account.lane)))
        .child(div().flex_1())
        .child(div().text_size(11).text_color(t.dim).max_w(180).truncate().child(account.handle ?? "")))
      .when(hasData, (el) => el
        .child(this.fbRow(t, "Pi", dayPct,
          `${Math.round(dayLeft)}/${Math.round(dayLimit)}`, resetIn(day.resetAt, now)))
        .when(bonus > 0, (row) => row.child(h_flex().h(22).gap(8).items_center()
          .child(div().w(46).flex_none().font_family(monoFont()).text_size(11.5).text_color(t.muted).child("FP BON"))
          .child(div().flex_1().text_size(11.5).text_color(t.dim).child("Bonus-Wallet"))
          .child(div().text_size(12).text_color(t.foreground).child(`${Math.round(bonus)} cr`))))
        .when(premium > 0, (row) => row.child(h_flex().h(22).gap(8).items_center()
          .child(div().w(46).flex_none().font_family(monoFont()).text_size(11.5).text_color(t.muted).child("FP PRM"))
          .child(div().flex_1().text_size(11.5).text_color(t.dim).child("Premium-Credits"))
          .child(div().text_size(12).text_color(t.foreground).child(`${Math.round(premium)} cr`)))))
      .when(!hasData, (el) => el.child(div().py(3).text_size(12).text_color(t.dim)
        .child(account.error || "Keine Daten (Freepi-API leer).")));
  }

  // OpenCode: Go-Fenster wie AGY (Rest in Prozent) oder Free-Modelle heute.
  ocWindowRow(t, w, now) {
    const left = typeof w.leftPercent === "number" ? w.leftPercent : 0;
    const band = t[bandOfLeft(left)];
    return h_flex().h(22).gap(8).items_center()
      .child(div().w(46).flex_none().font_family(monoFont()).text_size(11.5).text_color(t.muted)
        .child(OC_TAG[w.id] ?? `OC ${String(w.id ?? "").toUpperCase()}`))
      .child(bar(t, band, left))
      .child(div().w(56).flex_none().text_right().text_size(12).text_color(band).child(`${Math.round(left)}% left`))
      .child(div().w(54).flex_none().text_right().text_size(11.5).text_color(t.dim).child(resetIn(w.resetAt, now)));
  }

  ocFreeRow(t, w, now) {
    if (typeof w.leftPercent === "number") return this.ocWindowRow(t, w, now);
    const requests = num(w.requests ?? w.used);
    const tokens = short(num(w.tokens));
    const count = typeof w.limit === "number" && w.limit > 0 ? `${requests}/${w.limit}` : `${requests}`;
    return h_flex().h(22).gap(8).items_center()
      .child(div().w(46).flex_none().font_family(monoFont()).text_size(11.5).text_color(t.muted).child("OC TAG"))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim)
        .child(`Free: ${count} Anfragen · ${tokens} Tok`))
      .child(div().w(54).flex_none().text_right().text_size(11.5).text_color(t.dim).child(resetIn(w.resetAt, now)));
  }

  ocAccount(t, account, index, now) {
    const wins = account.windows ?? [];
    const limited = wins.some((w) => w.limited);
    return v_flex().id(`oc-${index}`).px(14).pt(6).pb(10)
      .when(index > 0, (el) => el.border_t(1).border_color(t.border))
      .child(h_flex().h(34).gap(9).items_center()
        .child(svg("icons/opencode.svg").size(16).flex_none().text_color(t.muted))
        .child(div().font_semibold().child(account.name ?? "OpenCode"))
        .when(Boolean(account.plan), (el) => el.child(div().px(5).py(1).rounded(4).border_1().border_color(t.border)
          .text_size(10).text_color(t.muted).child(account.plan)))
        .when(limited, (el) => el.child(div().text_size(11.5).text_color(t.ansi1).child("⚠ limit")))
        .child(div().flex_1())
        .child(div().text_size(11).text_color(t.dim).max_w(180).truncate().child(account.email ?? "")))
      .children(wins.filter((w) => w.id !== "free").map((w) => this.ocWindowRow(t, w, now)))
      .children(wins.filter((w) => w.id === "free").map((w) => this.ocFreeRow(t, w, now)))
      .when(wins.length === 0, (el) => el.child(div().py(3).text_size(12).text_color(t.dim)
        .child(account.error || "Keine Daten (OpenCode leer).")));
  }

  emptyState(t, title, hint) {
    return v_flex().items_center().justify_center().gap(6).px(24).py(18)
      .child(div().font_semibold().text_size(14).child(title))
      .child(div().text_center().text_size(12.5).text_color(t.dim).child(hint));
  }

  section(t, now) {
    const agyCount = this.agyAccounts.length;
    const cfCount = this.cfAccounts.length;
    const fbCount = this.fbAccounts.length;
    const fpCount = this.fpAccounts.length;
    const ocCount = this.ocAccounts.length;
    const allEmpty = agyCount === 0 && cfCount === 0 && fbCount === 0 && fpCount === 0 && ocCount === 0;
    return v_flex().id("usage-list").flex_1().min_h(0).overflow_y_scrollbar()
      .when(Boolean(this.agyError), (el) => el.child(div().px(14).py(6).text_size(11.5).text_color(t.ansi1).border_b(1).border_color(t.border)
        .child(`AGY: ${this.agyError}`)))
      .when(agyCount === 0, (el) => el.child(this.emptyState(t,
        this.agyError ? "Keine AGY-Daten" : "Noch keine AGY-Daten",
        "Die AGY-Werte kommen von `agy --print /usage` je Konto auf zima-orca und brauchen einen Moment.")))
      .children(this.agyAccounts.map((a, i) => this.agyAccount(t, a, i, now)))
      .when(Boolean(this.cfError), (el) => el.child(div().px(14).py(6).text_size(11.5).text_color(t.ansi1).border_t(1).border_color(t.border)
        .child(`Cloudflare: ${this.cfError}`)))
      .when(cfCount === 0, (el) => el.child(this.emptyState(t,
        this.cfError ? "Keine Cloudflare-Daten" : "Noch keine Cloudflare-Daten",
        "Die Tageswerte kommen von der Cloudflare-Analytics-API (zima-orca) und brauchen einen Moment.")))
      .when(!allEmpty && cfCount > 0, (el) => el.child(div().border_t(1).border_color(t.border)))
      .children(this.cfAccounts.map((a, i) => this.cfAccount(t, a, i, now)))
      .when(Boolean(this.fbError), (el) => el.child(div().px(14).py(6).text_size(11.5).text_color(t.ansi1).border_t(1).border_color(t.border)
        .child(`Freebuff: ${this.fbError}`)))
      .when(fbCount === 0, (el) => el.child(this.emptyState(t,
        this.fbError ? "Keine Freebuff-Daten" : "Noch keine Freebuff-Daten",
        "Die Freebuff-Werte kommen aus der Session-API (zima-orca) und brauchen einen Moment.")))
      // Ein Icon fuer die ganze Gruppe: die Zeilen darunter heissen nur noch FB 1/FB 2.
      .when(!allEmpty && fbCount > 0, (el) => el.child(v_flex()
        .border_t(1).border_color(t.border)
        .child(h_flex().h(26).px(14).gap(8).items_center()
          .child(svg("mods/zima-menu/icons/freebuff.svg").size(14).flex_none().text_color(t.muted))
          .child(div().text_size(11.5).text_color(t.muted).child("Freebuff")))))
      .children(this.fbAccounts.map((a, i) => this.fbAccount(t, a, i, now)))
      .when(Boolean(this.fpError), (el) => el.child(div().px(14).py(6).text_size(11.5).text_color(t.ansi1).border_t(1).border_color(t.border)
        .child(`Freepi: ${this.fpError}`)))
      .when(fpCount === 0, (el) => el.child(this.emptyState(t,
        this.fpError ? "Keine Freepi-Daten" : "Noch keine Freepi-Daten",
        "Die Freepi-Werte kommen aus der /me-API (zima-orca) und brauchen einen Moment.")))
      .when(!allEmpty && fpCount > 0, (el) => el.child(div().border_t(1).border_color(t.border)))
      .children(this.fpAccounts.map((a, i) => this.fpAccount(t, a, i, now)))
      .when(Boolean(this.ocError), (el) => el.child(div().px(14).py(6).text_size(11.5).text_color(t.ansi1).border_t(1).border_color(t.border)
        .child(`OpenCode: ${this.ocError}`)))
      .when(ocCount === 0, (el) => el.child(this.emptyState(t,
        this.ocError ? "Keine OpenCode-Daten" : "Noch keine OpenCode-Daten",
        "Die OpenCode-Werte kommen aus opencode.db bzw. der Go-API auf zima-orca und brauchen einen Moment.")))
      .when(!allEmpty && ocCount > 0, (el) => el.child(div().border_t(1).border_color(t.border)))
      .children(this.ocAccounts.map((a, i) => this.ocAccount(t, a, i, now)));
  }

  footer(t) {
    const stamps = [];
    if (this.agyUpdatedAt) stamps.push(`AGY ${clock(this.agyUpdatedAt)}`);
    if (this.cfUpdatedAt) stamps.push(`CF ${clock(this.cfUpdatedAt)}`);
    if (this.fbUpdatedAt) stamps.push(`FB ${clock(this.fbUpdatedAt)}`);
    if (this.fpUpdatedAt) stamps.push(`FP ${clock(this.fpUpdatedAt)}`);
    if (this.ocUpdatedAt) stamps.push(`OC ${clock(this.ocUpdatedAt)}`);
    return h_flex().h(40).flex_none().px(14).gap(8).items_center().border_t(1).border_color(t.border)
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim)
        .child(stamps.length ? `Updated ${stamps.join(" · ")}` : "—"))
      .child(div().id("usage-refresh").h(26).px(10).flex().items_center().gap(5).rounded(6).cursor_pointer()
        .bg(this.busy ? t.raised : t.chrome).border_1().border_color(t.border)
        .text_size(12).text_color(this.busy ? t.dim : t.foreground)
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { if (!this.busy) this.refreshAll(cx); })
        .child(this.busy ? svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.dim).spin(900) : div())
        .child(this.busy ? "Refreshing…" : "Refresh r"));
  }

  // A small window folds the whole right column to a rail and tells the
  // other mods the window is narrow (so the chrome part folds the left sidebar
  // too). The rail simply lists every percent value; there is no hover -
  // widen the window to get the full panel back. Small is decided by the
  // work-area width (auto-adopt's shared "work.width"); the panel's own
  // width is only a fallback before that arrives, because a folded panel
  // is RAIL_PX wide and would look "small" forever.
  measure(w) {
    if (checking()) return;
    this.lastW = w;
    const workW = shared("work.width");
    const small = typeof workW === "number" ? workW < WORK_NARROW : w < COLLAPSE_BELOW;
    if (!this.autoCollapsed) {
      if (!small) this.lastFullW = w;
      if (small) {
        this.autoCollapsed = true;
        setShared("window.narrow", true);
        run("layout.resize", { id: "panel", px: RAIL_PX });
      }
    } else if (!small) {
      this.autoCollapsed = false;
      setShared("window.narrow", false);
      run("layout.resize", { id: "panel", px: this.lastFullW ?? DEFAULT_PANEL_PX });
    }
  }

  // One folded-rail entry: tiny dim label over the percent, in band colour.
  railEntry(t, label, text, band) {
    return v_flex().items_center().gap(0).flex_none()
      .child(div().font_family(monoFont()).text_size(9).text_color(t.dim).child(label))
      .child(div().text_size(11.5).font_semibold().text_color(band).child(text));
  }

  // Folded rail: every value as a percent, grouped like the full panel -
  // AGY windows per account, then the Cloudflare metrics per account
  // (daily top rows plus the monthly R2 rows, as percent of their cap),
  // Freebuff (Tagespool) und zuletzt Freepi (Credits heute).
  rail(t) {
    const entries = [];
    const groups = [];
    for (const a of this.agyAccounts) {
      const wins = [...(a.windows ?? [])].filter(visibleWindow).sort((x, y) =>
        ((FAMILY_ORDER[x.family] ?? 9) - (FAMILY_ORDER[y.family] ?? 9)) ||
        ((WINDOW_ORDER[x.window] ?? 9) - (WINDOW_ORDER[y.window] ?? 9)));
      groups.push({
        icon: svg("icons/antigravity.svg").size(14).flex_none().text_color(t.muted),
        rows: wins.map((w) => {
          const left = typeof w.leftPercent === "number" ? w.leftPercent : 0;
          return this.railEntry(t, TAG[w.family]?.[w.window] ?? `${w.family} ${w.window}`,
            `${Math.round(left)}%`, t[bandOfLeft(left)]);
        }),
      });
    }
    for (const a of this.cfAccounts) {
      const rows = top(a.today).map((m) => this.railEntry(t, LABEL[m.key],
        `${m.pct >= 10 ? Math.round(m.pct) : m.pct.toFixed(1)}%`, t[bandOfUsed(m.pct)]));
      for (const k of Object.keys(MONTHLY)) {
        if (num(a.month?.[k]) > 0) {
          const p = pct(num(a.month[k]), MONTHLY[k]);
          rows.push(this.railEntry(t, MONTHLY_LABEL[k],
            `${p >= 10 ? Math.round(p) : p.toFixed(1)}%`, t[bandOfUsed(p)]));
        }
      }
      groups.push({
        icon: svg("mods/sidebar-zima/cloudflare.svg").size(13).flex_none().text_color(t.muted),
        rows,
      });
    }
    // Freebuff: ein Blitz fuer alle Konten, darunter eine Zeile je Konto (FB 1, FB 2).
    if (this.fbAccounts.length) {
      const rows = [];
      for (const a of this.fbAccounts) {
        const day = a.daily ?? {};
        if (!(num(day.limit) > 0)) continue;
        const left = leftPct(num(day.remaining), num(day.limit));
        rows.push(this.railEntry(t, a.name ?? "FB", `${Math.round(left)}%`, t[bandOfLeft(left)]));
      }
      if (rows.length) {
        groups.push({
          icon: svg("mods/zima-menu/icons/freebuff.svg").size(14).flex_none().text_color(t.muted),
          rows,
        });
      }
    }
    for (const a of this.fpAccounts) {
      const day = a.daily ?? {};
      const rows = [];
      if (num(day.limit) > 0) {
        const left = leftPct(num(day.remaining), num(day.limit));
        rows.push(this.railEntry(t, "Pi", `${Math.round(left)}%`, t[bandOfLeft(left)]));
      }
      if (rows.length) {
        groups.push({
          icon: svg("icons/pi.svg").size(14).flex_none().text_color(t.muted),
          rows,
        });
      }
    }
    for (const a of this.ocAccounts) {
      const rows = [];
      for (const w of a.windows ?? []) {
        const tag = OC_RAIL_TAG[w.id] ?? "OC";
        if (w.id === "free" && typeof w.leftPercent !== "number") {
          rows.push(this.railEntry(t, tag, `${num(w.requests ?? w.used)}`, t.muted));
        } else if (typeof w.leftPercent === "number") {
          rows.push(this.railEntry(t, tag, `${Math.round(w.leftPercent)}%`, t[bandOfLeft(w.leftPercent)]));
        }
      }
      if (rows.length) {
        groups.push({
          icon: svg("icons/opencode.svg").size(14).flex_none().text_color(t.muted),
          rows,
        });
      }
    }
    const col = v_flex().size_full().items_center().pt(10).pb(10).gap(8).overflow_y_scrollbar();
    if (groups.length === 0) {
      col.child(svg("icons/antigravity.svg").size(16).flex_none().text_color(t.muted))
        .child(div().text_size(11).text_color(t.dim).child("-"));
      return col;
    }
    groups.forEach((g, i) => {
      if (i > 0) col.child(div().w(20).border_t(1).border_color(t.border));
      col.child(g.icon);
      for (const r of g.rows) col.child(r);
    });
    return col;
  }

  render(cx) {
    const t = theme(), now = Date.now();
    const rail = this.autoCollapsed;
    return v_flex().id("usage").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border)
      .text_color(t.foreground).text_size(13).track_focus(this.handle)
      .on_size_change((size) => this.measure(size.width))
      .on_mouse_down("left", (_e, cx) => { this.handle.focus(); })
      .on_key_down((e, cx) => { if (e.key === "r" && !this.busy) { this.refreshAll(cx); cx.stop_propagation(); } })
      .when(rail, (el) => el.child(this.rail(t)))
      .when(!rail, (el) => el.child(this.section(t, now)).child(this.footer(t)));
  }
}
