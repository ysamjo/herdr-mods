// Sidebar-Zima: linke Sidebar (Kopf + Spaces) und rechtes Usage-Panel in einem Mod.
// Die Layout-Blöcke wählen den Teil über content.props.part:
//   "chrome"  Sidebar-Kopf mit Logo, Suche und Sidebar-Schalter (inkl. AGY-Guard)
//   "spaces"  Workspace-Liste mit Agenten
//   "usage"   Usage-Panel (AGY, Cloudflare, Freebuff, Freepi, OpenCode)

import { View } from "gpui-kit";
import { props } from "herdr";

import Chrome from "./chrome.js";
import Spaces from "./spaces.js";
import Usage from "./usage.js";

const PARTS = { chrome: Chrome, spaces: Spaces, usage: Usage };

export default class SidebarZima extends View {
  init(p, cx) {
    const pr = props() ?? p ?? {};
    const Part = PARTS[pr.part] ?? Spaces;
    this.part = new Part();
    this.part.init?.(pr, cx);
  }

  render(cx) {
    return this.part.render(cx);
  }

  async close(cx) {
    return this.part?.close?.(cx);
  }
}
