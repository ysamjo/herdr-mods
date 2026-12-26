#!/usr/bin/env node
/**
 * CodeBuddy hook -> Herdr status bridge.
 *
 * CodeBuddy (like Claude Code) runs `hook.mjs <Event>` for the events this mod
 * installs into ~/.codebuddy/settings.json and pipes the event payload to
 * stdin. Each event maps to one Herdr state, so the pane icon follows the turn
 * exactly instead of guessing from a log file:
 *
 *   SessionStart        idle     (CodeBuddy is up, waiting for a prompt)
 *   UserPromptSubmit    working
 *   Stop / StopFailure  done
 *   PermissionRequest   blocked  (CodeBuddy waits for a decision)
 *   Notification        blocked  (only a permission prompt)
 *   SessionEnd          clear    (removes the agent from Herdr's list)
 *
 * In `codebuddy -p` CodeBuddy fires SessionStart *after* UserPromptSubmit. A
 * per-session marker makes SessionStart stay quiet once a prompt was seen, so
 * the idle report cannot overwrite `working` there; in the TUI the order is
 * normal and the marker does not exist yet.
 *
 * Silent outside Herdr (no HC_TERMINAL_ID) and with
 * `CODEBUDDY_HERDR_STATUS=0`. Set `CODEBUDDY_HERDR_DEBUG=1` and pass
 * CODEBUDDY_HERDR_STATUS_TTY to see why a report found no terminal.
 *
 * Hooks must never fail a session: the exit code is always 0, because a
 * PermissionRequest hook treats non-zero as an error and prints stderr.
 */

import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

import { cleanText, createReporter } from "../lib/report.mjs";

const { APP, osc, makeWriter } = createReporter("codebuddy", "CODEBUDDY_HERDR_STATUS_TTY");

const DEBUG = process.env.CODEBUDDY_HERDR_DEBUG === "1";
const OFF_VALUES = new Set(["0", "false", "off", "no", "disabled"]);

function debug(message) {
  if (!DEBUG) return;
  try {
    process.stderr.write(`[codebuddy-status] ${message}\n`);
  } catch {
    // stderr is gone; nothing useful to do
  }
}

/** One marker per session in the state dir. */
function markerPath(payload) {
  const stateHome =
    process.env.XDG_STATE_HOME || join(process.env.HOME || homedir(), ".local", "state");
  const dir = join(stateHome, "codebuddy-status");
  const session =
    typeof payload.session_id === "string" && payload.session_id
      ? payload.session_id
      : createHash("sha1")
          .update(String(payload.transcript_path ?? process.cwd()))
          .digest("hex");
  return join(dir, `${session.replace(/[^A-Za-z0-9_.-]/g, "_")}.prompted`);
}

function markPrompted(payload) {
  try {
    const path = markerPath(payload);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${Date.now()}\n`);
  } catch (error) {
    debug(`marker not written: ${String(error)}`);
  }
}

function prompted(payload) {
  try {
    readFileSync(markerPath(payload));
    return true;
  } catch {
    return false;
  }
}

function clearMarker(payload) {
  try {
    rmSync(markerPath(payload), { force: true });
  } catch {
    // nothing to clean
  }
}

/** The title stays the project folder CodeBuddy runs in. */
function titleFor(payload) {
  const cwd = typeof payload.cwd === "string" && payload.cwd ? payload.cwd : process.cwd();
  return cleanText(basename(cwd), 192);
}

/** Notification is only interesting while CodeBuddy waits for a decision. */
function isPermissionPrompt(payload) {
  const type = String(payload.notification_type ?? "").toLowerCase();
  if (type === "permission_prompt" || type === "permission_request") return true;
  if (type) return false;
  return /permission|approve|allow/u.test(String(payload.message ?? ""));
}

/**
 * Maps one hook event to the fields of an OSC 7501 report. `null` means
 * "nothing to say" (the event does not change the visible state).
 */
export function transition(event, payload) {
  switch (event) {
    case "SessionStart":
      // -p mode: the prompt hook already reported working before this fires.
      return prompted(payload) ? null : { state: "idle" };
    case "UserPromptSubmit":
      markPrompted(payload);
      return { state: "working" };
    case "Stop":
      return { state: "done" };
    case "StopFailure":
      return { state: "done", kind: "error", msg: payload.error ?? payload.error_details };
    case "PermissionRequest":
      return { state: "blocked", kind: "permission", msg: payload.tool_name };
    case "Notification":
      return isPermissionPrompt(payload) ? { state: "blocked", kind: "permission" } : null;
    case "SessionEnd":
      clearMarker(payload);
      return { state: "clear" };
    default:
      return null;
  }
}

async function readPayload() {
  if (process.stdin.isTTY) return {};
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" ? value : {};
  } catch (error) {
    debug(`payload is not JSON: ${String(error)}`);
    return {};
  }
}

export async function main(argv = process.argv.slice(2)) {
  const event = argv[0] ?? "";
  const env = process.env;

  if (OFF_VALUES.has(String(env.CODEBUDDY_HERDR_STATUS ?? "").trim().toLowerCase())) {
    debug("disabled by CODEBUDDY_HERDR_STATUS");
    return 0;
  }
  if (!env.HC_TERMINAL_ID) {
    debug("not inside a Herdr terminal");
    return 0;
  }

  const payload = await readPayload();
  const next = transition(event, payload);
  if (!next) {
    debug(`${event}: no state change`);
    return 0;
  }
  if (typeof next.msg !== "string") delete next.msg;

  const text = osc({ ...next, app: APP, title: titleFor(payload) });
  const ok = makeWriter(env, debug)(text);
  debug(`reported ${next.state} for ${event}${ok ? "" : " (no tty)"}`);
  return 0;
}

/** True when this file is the script node was started with (also via symlink). */
function isEntrypoint() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntrypoint()) {
  main().then(
    () => process.exit(0),
    (error) => {
      debug(`failed: ${String(error)}`);
      process.exit(0);
    },
  );
}
