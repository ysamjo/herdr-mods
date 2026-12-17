// Status-Zima: Status-Brücken für CodeBuddy und Freebuff.
// Die eigentliche Arbeit läuft in den Hooks und Watchern unter codebuddy/ und freebuff/.

import { View, div } from "gpui-kit";

export default class StatusZima extends View {
  render() {
    return div().id("status-zima");
  }
}
