// Tabs-Zima: nur noch die Befehle, die das Zima-Layout wirklich nutzt.
// Die Tab-Leiste ist im Layout ausgeblendet; cmd-t und cmd-shift-u erreichen
// diesen Mod über nextCommand().

import { View, div } from "gpui-kit";
import { spaces, panes, run, nextCommand, checking } from "herdr";

function developerFolder(machine) {
  return machine === "zima-orca" ? "/home/andreas/projects/ysamjo" : "/Users/family/Developer";
}

export default class Tabs extends View {
  init(_props, cx) {
    if (checking()) return;
    cx.spawn(async () => {
      for (;;) {
        const command = await nextCommand();
        if (command === "open-usage") {
          run("layout.show", { id: "usage-panel" });
        } else if (command === "split") {
          this.splitPane();
        }
      }
    });
  }

  splitPane() {
    const space = spaces().find((s) => s.active);
    const allPanes = panes();
    const activeTab = space?.tabs?.find((t) => t.active) || space?.tabs?.[0];
    const tabPanes = activeTab ? allPanes.filter((p) => p.tab === activeTab.id) : [];
    const targetPane = activeTab
      ? (tabPanes.find((p) => p.focused) || tabPanes[0] || null)
      : null;

    if (!targetPane) {
      run("tab.new", { ...(space ? { space: space.id } : {}), folder: developerFolder(space?.machine) });
      return;
    }

    const zoomedPane = activeTab.zoomed ? tabPanes.find((p) => p.zoomed) : null;
    if (zoomedPane) {
      run("pane.zoom", { pane: zoomedPane.pane });
    }

    // Bei 2+ Panes im aktiven Tab nach unten splitten, sonst nach rechts.
    const direction = tabPanes.length >= 2 ? "down" : "right";
    run("pane.split", { direction, pane: targetPane.pane });
  }

  render() {
    return div().id("tabs-zima");
  }
}
