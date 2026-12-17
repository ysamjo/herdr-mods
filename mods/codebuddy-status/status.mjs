#!/usr/bin/env node
/**
 * Install, remove and inspect the CodeBuddy -> Herdr status bridge.
 *
 *   node status.mjs install      add the hooks to ~/.codebuddy/settings.json and
 *                                register the program in Herdr's programs.json
 *   node status.mjs uninstall    remove only the hook entries this mod added
 *   node status.mjs doctor       JSON: what is installed and what is missing
 *   node status.mjs path         JSON: the exact paths used
 *
 * The mod folder itself is linked by the repo's install.sh (or copied by hand).
 * This script only touches `~/.codebuddy/settings.json` and
 * `~/.config/herdr-app/programs.json`, and never rewrites an event's other
 * hooks.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "1.0.0";
const PROGRAM_KEY = "codebuddy";
const PROGRAM = {
  name: "CodeBuddy",
  icon: "mods/codebuddy-status/codebuddy.svg",
  tint: true,
  run: ["codebuddy"],
};

const EVENTS = [
  "SessionStart",
  "UserPromptSubmit",
  "Stop",
  "StopFailure",
  "PermissionRequest",
  "Notification",
  "SessionEnd",
];

const modDir = dirname(fileURLToPath(import.meta.url));
const hookPath = join(modDir, "hook.mjs");
const home = process.env.HOME || homedir();
const configDir =
  process.env.HERDR_CONFIG_DIR ||
  join(process.env.XDG_CONFIG_HOME || join(home, ".config"), "herdr-app");
const programsPath = join(configDir, "programs.json");
const codebuddyDir = process.env.CODEBUDDY_CONFIG_DIR || join(home, ".codebuddy");
const settingsPath = join(codebuddyDir, "settings.json");
const backupPath = `${settingsPath}.codebuddy-status.bak`;
const nodePath = process.execPath;

const args = process.argv.slice(2);
const command = args.find((arg) => !arg.startsWith("-")) || "doctor";

function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

function hookCommand(event) {
  return `${shellQuote(nodePath)} ${shellQuote(hookPath)} ${event}`;
}

function isOurs(entry) {
  return (
    Array.isArray(entry?.hooks) &&
    entry.hooks.some(
      (hook) => typeof hook?.command === "string" && hook.command.includes(hookPath),
    )
  );
}

function readJson(path, fallback) {
  if (!existsSync(path)) return { data: fallback, existed: false, valid: true };
  try {
    return { data: JSON.parse(readFileSync(path, "utf8")), existed: true, valid: true };
  } catch (error) {
    return { data: null, existed: true, valid: false, error: String(error) };
  }
}

function writeJson(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
}

function readSettings() {
  const result = readJson(settingsPath, {});
  if (!result.valid) {
    throw new Error(`${settingsPath} is not valid JSON (${result.error}); not touching it`);
  }
  if (!result.data || typeof result.data !== "object" || Array.isArray(result.data)) {
    throw new Error(`${settingsPath} is not a JSON object; not touching it`);
  }
  return result;
}

function installHooks() {
  const { data: settings, existed } = readSettings();
  if (existed && !existsSync(backupPath)) copyFileSync(settingsPath, backupPath);

  const hooks = settings.hooks && typeof settings.hooks === "object" ? settings.hooks : {};
  let changed = false;

  for (const event of EVENTS) {
    const current = Array.isArray(hooks[event]) ? hooks[event] : [];
    const kept = current.filter((entry) => !isOurs(entry));
    const next = [...kept, { hooks: [{ type: "command", command: hookCommand(event) }] }];
    if (JSON.stringify(next) !== JSON.stringify(current)) {
      hooks[event] = next;
      changed = true;
    }
  }

  settings.hooks = hooks;
  if (changed) writeJson(settingsPath, settings);
  return { changed, existed };
}

function uninstallHooks() {
  const { data: settings, existed } = readSettings();
  if (!existed) return { changed: false, existed: false };

  let changed = false;
  const hooks = settings.hooks && typeof settings.hooks === "object" ? settings.hooks : {};
  for (const event of EVENTS) {
    if (!Array.isArray(hooks[event])) continue;
    const kept = hooks[event].filter((entry) => !isOurs(entry));
    if (kept.length !== hooks[event].length) {
      changed = true;
      if (kept.length) hooks[event] = kept;
      else delete hooks[event];
    }
  }

  if (changed) writeJson(settingsPath, settings);
  return { changed, existed };
}

function readPrograms() {
  const result = readJson(programsPath, { programs: {} });
  if (!result.valid) {
    throw new Error(`${programsPath} is not valid JSON (${result.error}); not touching it`);
  }
  const data = result.data && typeof result.data === "object" ? result.data : { programs: {} };
  if (!data.programs || typeof data.programs !== "object") data.programs = {};
  return { data, existed: result.existed };
}

function sameProgram(value) {
  return JSON.stringify(value) === JSON.stringify(PROGRAM);
}

function installProgram() {
  const { data } = readPrograms();
  if (sameProgram(data.programs[PROGRAM_KEY])) return false;
  data.programs[PROGRAM_KEY] = PROGRAM;
  writeJson(programsPath, data);
  return true;
}

function uninstallProgram() {
  const { data, existed } = readPrograms();
  if (!existed) return false;
  if (!sameProgram(data.programs[PROGRAM_KEY])) return false;
  delete data.programs[PROGRAM_KEY];
  writeJson(programsPath, data);
  return true;
}

/** Hook entries that reference our script, by event, without changing anything. */
function installedEvents() {
  if (!existsSync(settingsPath)) return [];
  try {
    const settings = JSON.parse(readFileSync(settingsPath, "utf8"));
    const hooks = settings.hooks ?? {};
    return EVENTS.filter(
      (event) => Array.isArray(hooks[event]) && hooks[event].some((entry) => isOurs(entry)),
    );
  } catch {
    return [];
  }
}

function doctor() {
  const events = installedEvents();
  const programs = (() => {
    try {
      return readPrograms().data.programs;
    } catch {
      return {};
    }
  })();
  const problems = [];
  if (!existsSync(hookPath)) problems.push(`hook script missing: ${hookPath}`);
  if (!existsSync(settingsPath)) problems.push(`CodeBuddy settings missing: ${settingsPath}`);
  for (const event of EVENTS) {
    if (!events.includes(event)) problems.push(`hook not installed: ${event}`);
  }
  if (!sameProgram(programs[PROGRAM_KEY])) {
    problems.push(`program entry missing in ${programsPath}`);
  }
  return {
    version: VERSION,
    installed: problems.length === 0,
    hook: hookPath,
    node: nodePath,
    settings: settingsPath,
    programs: programsPath,
    events,
    program: programs[PROGRAM_KEY] ?? null,
    problems,
  };
}

function main() {
  switch (command) {
    case "install": {
      const hooks = installHooks();
      const program = installProgram();
      const report = doctor();
      console.log(
        JSON.stringify({ ok: report.installed, hooksChanged: hooks.changed, programAdded: program, ...report }, null, 2),
      );
      return report.installed ? 0 : 1;
    }
    case "uninstall": {
      const hooks = uninstallHooks();
      const program = uninstallProgram();
      console.log(JSON.stringify({ ok: true, hooksChanged: hooks.changed, programRemoved: program }, null, 2));
      return 0;
    }
    case "path":
      console.log(
        JSON.stringify({ mod: modDir, hook: hookPath, settings: settingsPath, programs: programsPath, node: nodePath }, null, 2),
      );
      return 0;
    case "doctor":
    default: {
      const report = doctor();
      console.log(JSON.stringify(report, null, 2));
      return report.installed ? 0 : 1;
    }
  }
}

try {
  process.exit(main());
} catch (error) {
  console.error(`codebuddy-status: ${String(error?.message ?? error)}`);
  process.exit(1);
}
