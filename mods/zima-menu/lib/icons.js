// Native CLI glyphs, the same set Herdr uses in its own menus; CodeBuddy,
// Cline, Freebuff and Perch have no native glyph, so mods/zima-menu/icons/
// has one each.

import { svg } from "gpui-kit";

export function cliIcon(key, t, size = 14) {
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
