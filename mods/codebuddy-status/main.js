// CodeBuddy Status: CodeBuddy terminals report their status to Herdr.
//
// The work is done by hook.mjs, which `status.mjs install` adds to
// ~/.codebuddy/settings.json. The hooks read CodeBuddy's own event payloads and
// write one OSC 7501 report to the pane, so the icons follow the turn exactly.
// This file only makes the folder a valid Herdr mod; it shows nothing and
// launches nothing.

import { View, div } from "gpui-kit";

export default class CodebuddyStatus extends View {
  render(cx) {
    return div().id("codebuddy-status");
  }
}
