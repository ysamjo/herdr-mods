/**
 * OSC 7501 reporting for Herdr (shared by the CodeBuddy and Cline bridges).
 *
 * The protocol is one escape sequence per report:
 *
 *   ESC ] 7501 ; state=<state>:app=<app>[:kind=<kind>][:title=<b64>][:msg=<b64>] ESC \
 *
 * Herdr replaces the whole record on every report, so `app` and `title` must be
 * sent every time. `title` and `msg` are base64 because they carry arbitrary
 * UTF-8; both are single-line, control-character-free and capped at 192 and
 * 2048 decoded bytes.
 *
 * Nothing here talks to Herdr: the report goes to the terminal, and Herdr reads
 * it from the pty. A hook has no stdout tty of its own (its stdio is piped to
 * the CLI), so the report is written to the controlling terminal with
 * `/dev/tty` and a few fallbacks.
 */

import { constants, openSync, writeSync, closeSync } from "node:fs";
import { execFileSync } from "node:child_process";

export const MAX_TITLE_BYTES = 192;
export const MAX_MSG_BYTES = 2048;
export const MAX_APP_BYTES = 32;

/** Cuts a string at a UTF-8 byte boundary, never through a code point. */
export function truncateUtf8(text, maxBytes) {
  const bytes = Buffer.from(text, "utf8");
  if (bytes.length <= maxBytes) return text;
  let end = maxBytes;
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--;
  return bytes.subarray(0, end).toString("utf8").replace(/\s+$/u, "");
}

/** One line, no control characters, no runs of whitespace, capped in bytes. */
export function cleanText(value, maxBytes) {
  if (typeof value !== "string") return "";
  const text = value
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/\s+/gu, " ")
    .trim();
  return truncateUtf8(text, maxBytes);
}

/** The protocol allows a small set of characters in `app`. */
export function cleanApp(value, fallback = "agent") {
  const app = String(value ?? fallback)
    .replace(/[^A-Za-z0-9_.+-]/g, "-")
    .slice(0, MAX_APP_BYTES);
  return app || fallback;
}

export function encodeBase64(text) {
  return Buffer.from(text, "utf8").toString("base64");
}

/** Builds one OSC 7501 report. */
export function osc({ state, kind, msg, title, app }) {
  const fields = [`state=${state}`, `app=${cleanApp(app)}`];
  if (kind) fields.push(`kind=${kind}`);
  const safeTitle = cleanText(title, MAX_TITLE_BYTES);
  if (safeTitle) fields.push(`title=${encodeBase64(safeTitle)}`);
  const safeMsg = cleanText(msg, MAX_MSG_BYTES);
  if (safeMsg) fields.push(`msg=${encodeBase64(safeMsg)}`);
  return `\x1b]7501;${fields.join(":")}\x1b\\`;
}

function ancestorTtys() {
  const ttys = [];
  let pid = process.ppid;
  for (let i = 0; i < 8 && pid > 1; i++) {
    let out;
    try {
      out = execFileSync("ps", ["-o", "tty=,ppid=", "-p", String(pid)], {
        encoding: "utf8",
        timeout: 500,
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    } catch {
      break;
    }
    const [tty, ppid] = out.split(/\s+/u);
    if (tty && /\d/u.test(tty) && !tty.includes("?")) {
      ttys.push(tty.startsWith("/dev/") ? tty : `/dev/${tty}`);
    }
    pid = Number(ppid);
  }
  return [...new Set(ttys)];
}

/**
 * Opens the terminal the report goes to. `/dev/tty` is the controlling
 * terminal of the hook (the CLI's pty). The rest are fallbacks for setups
 * where the hook lost its controlling terminal.
 */
export function openTty(envVar, env = process.env, debug = () => {}) {
  const override = env[envVar];
  const candidates = override ? [override] : ["/dev/tty"];

  if (!override) {
    if (process.stdout.isTTY) candidates.push("/dev/fd/1");
    if (process.stderr.isTTY) candidates.push("/dev/fd/2");
    if (process.stdin.isTTY) candidates.push("/dev/fd/0");
    candidates.push(...ancestorTtys());
  }

  const flags = constants.O_WRONLY | (constants.O_NOCTTY ?? 0);
  for (const path of candidates) {
    try {
      return openSync(path, flags);
    } catch (error) {
      debug(`${path} unavailable: ${String(error)}`);
    }
  }
  return null;
}

/** A synchronous writer: the report must not wait for the event loop. */
export function makeWriter(envVar, env = process.env, debug = () => {}) {
  let fd;
  return (text) => {
    if (fd === undefined) fd = openTty(envVar, env, debug);
    if (fd === null) return false;
    try {
      writeSync(fd, text);
      return true;
    } catch (error) {
      debug(`write failed: ${String(error)}`);
      try {
        closeSync(fd);
      } catch {
        // already closed
      }
      fd = undefined;
      return false;
    }
  };
}

/**
 * Binds the shared code to one CLI: its app name and its TTY override env var.
 * Returns { APP, osc, makeWriter } for the hook.
 */
export function createReporter(app, envVar) {
  return {
    APP: app,
    osc: (fields) => osc({ ...fields, app }),
    makeWriter: (env = process.env, debug = () => {}) => makeWriter(envVar, env, debug),
  };
}
