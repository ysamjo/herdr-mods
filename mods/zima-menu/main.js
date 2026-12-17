// Zima-Menü: Kontextmenü, Projekt-Picker, Worktree-Dialog und Handoff-Dialog
// teilen sich einen Mod. Über props.view wird die Ansicht gewählt:
//   "menu"        Kontextmenü (Standard, auch für terminal_menu)
//   "picker"      Projekt- und CLI-Auswahl
//   "worktree"    Worktree-Dialog
//   "handoff"     Übergabe-Dialog
//   "controller"  0-px-Block im Layout, öffnet den Picker per Tastenkürzel

import { View } from "gpui-kit";
import { props } from "herdr";

import Menu from "./menu.js";
import Picker from "./picker.js";
import Worktree from "./worktree.js";
import Handoff from "./handoff.js";
import Controller from "./controller.js";

const VIEWS = {
  menu: Menu,
  picker: Picker,
  worktree: Worktree,
  handoff: Handoff,
  controller: Controller,
};

export default class ZimaMenuRoot extends View {
  init(p, cx) {
    const pr = props() ?? p ?? {};
    const ViewClass = VIEWS[pr.view] ?? Menu;
    this.view = new ViewClass();
    this.view.init?.(pr, cx);
  }

  render(cx) {
    return this.view.render(cx);
  }

  async close(cx) {
    return this.view?.close?.(cx);
  }
}
