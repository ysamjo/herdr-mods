// Auto-Adopt: Terminals, die nicht von Herdr gestartet wurden (z. B. von Pairfob
// direkt über herdr-core), bekommen die Labels herdr.space/herdr.tab und tauchen
// damit im Fenster auf. Herdr adoptiert ein Terminal, sobald diese beiden Labels
// gesetzt sind, und schaltet dabei core-keep automatisch an.
//
// Jedes adoptierte Terminal bekommt einen eigenen Tab in dem Space, dessen
// Ordner zu seinem cwd passt (sonst der erste Space des Rechners, sonst ein
// neuer Space). Unteragenten (parent gesetzt) bleiben außen vor: sie gehören
// zu ihrem Eltern-Agenten und sollen die Liste nicht fluten.
//
// Der 0-px-Block sitzt in der Arbeitsfläche und meldet zusätzlich deren Breite
// als shared "work.width"; sidebar-zima nutzt das für die schmale Sidebar.

import { View, div } from "gpui-kit";
import { spaces, terminals, hc, checking, setShared } from "herdr";

const SCAN_MS = 4000;
const SPACE_LABEL = "herdr.space";
const TAB_LABEL = "herdr.tab";

// Adressen, die schon ein Label bekommen haben (oder es nicht mehr brauchen).
// Verhindert, dass ein Terminal bei jedem Scan erneut angefasst wird, während
// Herdr die Änderung noch nicht übernommen hat.
const handled = new Set();
const pending = new Set();

let lastWorkW = null;
function reportWorkWidth(w) {
  if (typeof w !== "number") return;
  if (lastWorkW !== null && Math.abs(w - lastWorkW) <= 4) return;
  lastWorkW = w;
  setShared("work.width", Math.round(w));
}

function machineOf(address) {
  const i = address.indexOf("/");
  return i >= 0 ? address.slice(0, i) : null;
}

function localId(id) {
  const i = id.indexOf("/");
  return i >= 0 ? id.slice(i + 1) : id;
}

function newTabId() {
  let s = "tb";
  for (let i = 0; i < 32; i++) s += "0123456789abcdef"[Math.floor(Math.random() * 16)];
  return s;
}

// Der Space, in den ein Terminal gehört: gleicher Rechner, Ordner ist ein
// Präfix des cwd; sonst der erste Space des Rechners.
function targetSpace(machine, cwd) {
  const all = spaces().filter((s) => (s.machine ?? null) === machine);
  if (!all.length) return null;
  if (cwd) {
    const match = all.find((s) => s.folder && (cwd === s.folder || cwd.startsWith(s.folder.replace(/\/+$/, "") + "/")));
    if (match) return match;
  }
  return all[0];
}

export default class AutoAdopt extends View {
  init(_props, cx) {
    if (checking()) return;
    cx.timer.every(SCAN_MS, (cx) => this.scan(cx));
    cx.timer.after(1500, (cx) => this.scan(cx));
  }

  async scan(cx) {
    for (const t of terminals()) {
      const address = t?.address;
      if (!address || t.state !== "live") continue;
      if (t.labels?.[SPACE_LABEL] && t.labels?.[TAB_LABEL]) continue;
      if (t.parent) continue; // Unteragent: bleibt bei seinem Eltern-Agenten
      if (handled.has(address) || pending.has(address)) continue;

      const machine = machineOf(address);
      const space = targetSpace(machine, t.cwd);
      if (!space) continue;

      pending.add(address);
      try {
        const args = [
          "label",
          address,
          `${SPACE_LABEL}=${localId(space.id)}`,
          `${TAB_LABEL}=${newTabId()}`,
        ];
        const r = await hc(args);
        if (r.code === 0) {
          handled.add(address);
        } else {
          // Kein harter Fehler: beim nächsten Scan erneut versuchen, aber nicht
          // in einer Schleife toasten.
          handled.add(address);
        }
      } catch {
        handled.add(address);
      } finally {
        pending.delete(address);
      }
    }
    cx.notify();
  }

  render(_cx) {
    return div()
      .id("auto-adopt")
      .size_full()
      .on_size_change((size) => reportWorkWidth(size.width));
  }
}
