// after-edit (PostToolUse: Edit, Write).
// Formats the edited file with Prettier. For a `.ts` file under
// `packages/<p>/`, then type-checks that package and reports errors as
// `path:line:col TSnnnn message` with exit 2, so the agent fixes them at once.
// Anything else that goes wrong warns and allows (fails open).
import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { deny, isMain, readInput, warn } from "./lib/protocol.mjs";

/** The repository root: two levels above this file. */
const root = resolve(import.meta.dirname, "../..");
/** Each tool gets this long before the hook gives up with a warning. */
const TIMEOUT_MS = 30_000;

/**
 * Runs a node script from the repo's node_modules.
 * @param {string} script Path relative to the repo root.
 * @param {string[]} args
 */
function runNode(script, args) {
  return spawnSync(process.execPath, [join(root, script), ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: TIMEOUT_MS,
    maxBuffer: 16 * 1024 * 1024,
  });
}

/**
 * Turns `file(l,c): error TSnnnn: message` lines into `file:l:c TSnnnn message`.
 * @param {string} output
 * @returns {string[]}
 */
export function tscErrors(output) {
  /** @type {string[]} */
  const lines = [];
  for (const line of output.split("\n")) {
    const m = /^(.+)\((\d+),(\d+)\): error (TS\d+): (.*)$/.exec(line.trimEnd());
    if (m) lines.push(`${m[1]}:${m[2]}:${m[3]} ${m[4]} ${m[5]}`);
  }
  return lines;
}

/** @param {import("./lib/protocol.mjs").HookInput} input */
function afterEdit(input) {
  const filePath = input.tool_input?.file_path;
  if (typeof filePath !== "string" || filePath === "") return;
  const file = isAbsolute(filePath) ? filePath : resolve(input.cwd ?? root, filePath);
  if (!existsSync(file)) return;
  const rel = relative(root, realpathSync(file));
  if (rel.startsWith("..") || isAbsolute(rel)) return; // outside this repo

  const prettier = "node_modules/prettier/bin/prettier.cjs";
  if (!existsSync(join(root, prettier))) {
    warn("after-edit skipped: node_modules is missing. Run pnpm install.");
    return;
  }
  const formatted = runNode(prettier, ["--write", "--ignore-unknown", file]);
  if (formatted.error || formatted.status !== 0) {
    const why = formatted.error ? formatted.error.message : (formatted.stderr ?? "").trim();
    warn(`after-edit: prettier could not format ${rel}: ${why.split("\n").slice(0, 5).join(" ")}`);
    return;
  }

  const pkg = /^packages\/([^/]+)\/.+\.(?:ts|mts|cts|tsx)$/.exec(rel.split("\\").join("/"));
  if (!pkg) return;
  const project = `packages/${pkg[1]}`;
  if (!existsSync(join(root, project, "tsconfig.json"))) return;
  const tsc = "node_modules/typescript/bin/tsc";
  if (!existsSync(join(root, tsc))) {
    warn("after-edit skipped the type check: node_modules is missing. Run pnpm install.");
    return;
  }
  const checked = runNode(tsc, ["--noEmit", "--pretty", "false", "-p", project]);
  if (checked.error) {
    warn(`after-edit: tsc did not finish for ${project}: ${checked.error.message}`);
    return;
  }
  if (checked.status === 0) return;
  const errors = tscErrors(`${checked.stdout ?? ""}\n${checked.stderr ?? ""}`);
  if (errors.length === 0) {
    warn(`after-edit: tsc failed for ${project} with exit ${checked.status} and no error lines.`);
    return;
  }
  deny(`after-edit: tsc found ${errors.length} error(s) in ${project}:\n${errors.join("\n")}`);
}

if (isMain(import.meta.url)) {
  try {
    afterEdit(await readInput());
  } catch (error) {
    warn(`after-edit failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
