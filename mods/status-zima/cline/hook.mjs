#!/usr/bin/env node
/**
 * Cline hook -> Herdr status bridge.
 *
 * Cline runs every file in ~/.cline/hooks whose name (without extension) is a
 * hook event, and pipes the event payload to stdin. This bridge installs one
 * file per event (status.mjs) and turns the event into a Herdr report:
 *
 *   TaskStart        working  (a task started)
 *   TaskResume       working  (a task was resumed)
 *   UserPromptSubmit working
 *   TaskComplete     done     (turn finished)
 *   TaskError        done + kind=error
 *   TaskCancel       idle     (cancelled, back to the prompt)
 *   SessionShutdown  clear    (removes the agent from Herdr's list)
 *
 * Cline's own names for the same events (agent_start, agent_end, …) are
 * accepted too, so the mapping does not depend on which spelling arrives.
 *
 * Silent outside Herdr (no HC_TERMINAL_ID) and with
 * `CLINE_HERDR_STATUS=0`. Set `CLINE_HERDR_DEBUG=1` and pass
 * CLINE_HERDR_STATUS_TTY to see why a report found no terminal.
 *
 * Hooks must never fail a session: the exit code is always 0.
 */

import { realpathSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";

import { cleanText, createReporter } from "../lib/report.mjs";

const { APP, osc, makeWriter } = createReporter("cline", "CLINE_HERDR_STATUS_TTY");

const DEBUG = process.env.CLINE_HERDR_DEBUG === "1";
const OFF_VALUES = new Set(["0", "false", "off", "no", "disabled"]);

const ALIASES = new Map(
  [
    ["TaskStart", "TaskStart"],
    ["agent_start", "TaskStart"],
    ["TaskResume", "TaskResume"],
    ["agent_resume", "TaskResume"],
    ["UserPromptSubmit", "UserPromptSubmit"],
    ["prompt_submit", "UserPromptSubmit"],
    ["TaskComplete", "TaskComplete"],
    ["agent_end", "TaskComplete"],
    ["TaskError", "TaskError"],
    ["agent_error", "TaskError"],
    ["TaskCancel", "TaskCancel"],
    ["agent_abort", "TaskCancel"],
    ["SessionShutdown", "SessionShutdown"],
    ["session_shutdown", "SessionShutdown"],
  ],
);

function debug(message) {
  if (!DEBUG) return;
  try {
    process.stderr.write(`[cline-status] ${message}\n`);
  } catch {
    // stderr is gone; nothing useful to do
  }
}

/** The title stays the project folder Cline runs in. */
function titleFor(payload) {
  const roots = Array.isArray(payload.workspaceRoots) ? payload.workspaceRoots : [];
  const root = roots.find((r) => typeof r === "string" && r);
  const cwd =
    (typeof payload.cwd === "string" && payload.cwd) ||
    root ||
    (typeof payload.workspaceRoot === "string" && payload.workspaceRoot) ||
    process.cwd();
  return cleanText(basename(cwd), 192);
}

/**
 * Maps one Cline hook event to the fields of an OSC 7501 report. `null` means
 * "nothing to say" (the event does not change the visible state).
 */
export function transition(event, payload) {
  switch (event) {
    case "TaskStart":
    case "TaskResume":
    case "UserPromptSubmit":
      return { state: "working" };
    case "TaskComplete":
      return { state: "done" };
    case "TaskError":
      return { state: "done", kind: "error", msg: payload.error ?? payload.message };
    case "TaskCancel":
      return { state: "idle" };
    case "SessionShutdown":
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
  const event = ALIASES.get(argv[0] ?? "") ?? null;
  const env = process.env;

  if (OFF_VALUES.has(String(env.CLINE_HERDR_STATUS ?? "").trim().toLowerCase())) {
    debug("disabled by CLINE_HERDR_STATUS");
    return 0;
  }
  if (!env.HC_TERMINAL_ID) {
    debug("not inside a Herdr terminal");
    return 0;
  }
  if (!event) {
    debug(`${argv[0] ?? ""}: unknown hook event`);
    return 0;
  }

  const payload = await readPayload();
  const next = transition(event, payload);
  if (!next) {
    debug(`${event}: no state change`);
    return 0;
  }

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
