#!/usr/bin/env node
/**
 * Install, remove and inspect the Cline -> Herdr status bridge.
 *
 *   node status.mjs install      write the hook files into ~/.cline/hooks and
 *                                register the program in Herdr's programs.json
 *   node status.mjs uninstall    remove only the hook files this mod wrote
 *   node status.mjs doctor       JSON: what is installed and what is missing
 *   node status.mjs path         JSON: the exact paths used
 *
 * Cline runs every file in its hook directory whose basename (without the
 * extension, so `TaskStart`, `TaskStart.sh`, `TaskStart.bash`) is a hook event.
 * Other tools already use `TaskStart` and `TaskStart.sh`, so this bridge writes
 * `<Event>.bash` and never touches their files.
 *
 * The mod folder itself is linked by the repo's install.sh (or by hand). This
 * script only touches `~/.cline/hooks` and `~/.config/herdr-app/programs.json`.
 */

import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "1.0.0";
const PROGRAM_KEY = "cline";
const PROGRAM = {
  name: "Cline",
  icon: "mods/status-zima/cline/cline.svg",
  tint: true,
  run: ["cline", "--tui"],
};

const EVENTS = [
  "TaskStart",
  "TaskResume",
  "UserPromptSubmit",
  "TaskComplete",
  "TaskError",
  "TaskCancel",
  "SessionShutdown",
];

const modDir = dirname(fileURLToPath(import.meta.url));
const hookPath = join(modDir, "hook.mjs");
const home = process.env.HOME || homedir();
const configDir =
  process.env.HERDR_CONFIG_DIR ||
  join(process.env.XDG_CONFIG_HOME || join(home, ".config"), "herdr-app");
const programsPath = join(configDir, "programs.json");
const clineDir = process.env.CLINE_CONFIG_DIR || join(home, ".cline");
const hooksDir = join(clineDir, "hooks");
const nodePath = process.execPath;

const args = process.argv.slice(2);
const command = args.find((arg) => !arg.startsWith("-")) || "doctor";

function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

function hookFile(event) {
  return join(hooksDir, `${event}.bash`);
}

function hookScript(event) {
  return [
    "#!/usr/bin/env bash",
    "# cline-status: Cline-Meldet Cline-Zustand an Herdr (Mod status-zima).",
    "# Entfernen mit:",
    `#   node ${shellQuote(join(modDir, "status.mjs"))} uninstall`,
    "# Ein Fehler hier darf nie den Agenten blockieren: Exit-Code ist immer 0.",
    `exec ${shellQuote(nodePath)} ${shellQuote(hookPath)} ${event} || exit 0`,
    "",
  ].join("\n");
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

function installHooks() {
  mkdirSync(hooksDir, { recursive: true });
  let changed = 0;
  for (const event of EVENTS) {
    const path = hookFile(event);
    const next = hookScript(event);
    let current = null;
    try {
      current = readFileSync(path, "utf8");
    } catch {
      current = null;
    }
    if (current === next) continue;
    writeFileSync(path, next);
    chmodSync(path, 0o755);
    changed += 1;
  }
  return { changed };
}

function uninstallHooks() {
  let removed = 0;
  for (const event of EVENTS) {
    const path = hookFile(event);
    try {
      if (!readFileSync(path, "utf8").includes(hookPath)) continue;
    } catch {
      continue;
    }
    rmSync(path, { force: true });
    removed += 1;
  }
  return { removed };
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

function installedEvents() {
  return EVENTS.filter((event) => {
    try {
      return readFileSync(hookFile(event), "utf8").includes(hookPath);
    } catch {
      return false;
    }
  });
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
  if (!existsSync(hooksDir)) problems.push(`Cline hook directory missing: ${hooksDir}`);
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
    hooksDir,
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
      console.log(JSON.stringify({ ok: true, hooksRemoved: hooks.removed, programRemoved: program }, null, 2));
      return 0;
    }
    case "path":
      console.log(
        JSON.stringify({ mod: modDir, hook: hookPath, hooksDir, programs: programsPath, node: nodePath }, null, 2),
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
  console.error(`cline-status: ${String(error?.message ?? error)}`);
  process.exit(1);
}
