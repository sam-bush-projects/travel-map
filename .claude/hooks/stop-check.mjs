// stop-check (Stop).
// On a dirty tree, runs `pnpm check` and blocks the stop once if it fails.
// A clean tree, or a stop that was already blocked once, is allowed.
// Anything that goes wrong (no git, no pnpm, a timeout) warns and allows.
// Blocks per stop: 1 (AGENTS.md Limits). stop_hook_active lets the second stop through.
import { spawnSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { block, isMain, readInput, warn } from "./lib/protocol.mjs";

/** The repository root: two levels above this file. */
const root = resolve(import.meta.dirname, "../..");
/** Below the 300 s timeout in .claude/settings.json, so the hook can still warn. */
const CHECK_TIMEOUT_MS = 270_000;
/** How many lines of check output the block reason carries. */
const TAIL_LINES = 30;

/**
 * Runs `pnpm check` (or `corepack pnpm check`) with stdout and stderr in one
 * file, so the output keeps its order.
 * @returns {{ status: number | null, output: string, error?: Error }}
 */
function runCheck() {
  const dir = mkdtempSync(join(tmpdir(), "stop-check-"));
  const logFile = join(dir, "check.log");
  try {
    /** @type {Error | undefined} */
    let error;
    let status = null;
    for (const [command, args] of /** @type {Array<[string, string[]]>} */ ([
      ["pnpm", ["check"]],
      ["corepack", ["pnpm", "check"]],
    ])) {
      const fd = openSync(logFile, "w");
      const result = spawnSync(command, args, {
        cwd: root,
        stdio: ["ignore", fd, fd],
        timeout: CHECK_TIMEOUT_MS,
      });
      closeSync(fd);
      error = result.error;
      status = result.status;
      // Only a missing command moves on to the fallback.
      if (!(error && /** @type {NodeJS.ErrnoException} */ (error).code === "ENOENT")) break;
    }
    const output = readFileSync(logFile, "utf8");
    return error ? { status, output, error } : { status, output };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** @param {import("./lib/protocol.mjs").HookInput} input */
function stopCheck(input) {
  if (input.stop_hook_active === true) {
    warn(
      "stop-check already blocked this stop once, so it lets it through. " +
        "Run pnpm check before you hand over.",
    );
    return;
  }

  const status = spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" });
  if (status.error || status.status !== 0) {
    const why = status.error ? status.error.message : (status.stderr ?? "").trim();
    warn(`stop-check skipped: git status failed: ${why}`);
    return;
  }
  if (status.stdout.trim() === "") return;

  const check = runCheck();
  if (check.error) {
    warn(`stop-check could not run pnpm check: ${check.error.message}`);
    return;
  }
  if (check.status === 0) return;

  const lines = check.output.trimEnd().split("\n");
  const failed =
    lines.findLast((l) => l.startsWith("check: FAILED at")) ??
    `check: FAILED at an unknown step (exit ${check.status})`;
  block(
    `stop-check: the tree has uncommitted changes and pnpm check fails.\n${failed}\n\n` +
      `Last ${TAIL_LINES} lines of output:\n${lines.slice(-TAIL_LINES).join("\n")}\n\n` +
      "Fix it and run pnpm check again before you stop.",
  );
}

if (isMain(import.meta.url)) {
  try {
    stopCheck(await readInput());
  } catch (error) {
    warn(`stop-check failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
