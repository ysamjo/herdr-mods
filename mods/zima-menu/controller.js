// Kleiner Layout-Block für Tastenkürzel: öffnet den Projekt-Picker als Dialog.

import { View, div } from "gpui-kit";
import { openOverlay, nextCommand, checking } from "herdr";

export default class Controller extends View {
  init(_props, cx) {
    if (checking()) return;
    cx.spawn(async () => {
      for (;;) {
        const command = await nextCommand();
        if (command === "picker") {
          openOverlay({
            mod: "zima-menu",
            kind: "dialog",
            width: 580,
            height: 500,
            props: { view: "picker" },
          });
        }
      }
    });
  }

  render() {
    return div().id("zima-menu-controller");
  }
}
