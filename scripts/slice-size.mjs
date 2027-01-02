// Measures a change against the slice size limits: `pnpm slice:size [--base <ref>] [--light]`.
// Diffs the merge base with the base (default origin/main) against the working tree, ignoring
// whitespace-only changes (`git diff -w`), plus untracked, non-ignored files. Prints one line;
// exits 0 within the cap with at most one spec touched (over the target adds a note), 1 over
// the cap or with more than one spec, 2 on an error (one `slice-size:` line on stderr).
// With --light, also exits 1 if the change no longer qualifies for the light route: over its
// line limit, or a path in `.github/security-paths.txt` changed (the globs of the working tree,
// of the merge base and of the merge base with origin/main together).
// Node built-ins only.
//
// Limits read from AGENTS.md (the values live there, not here):
//   Core lines per slice: 400 (the target)
//   Core lines per slice, hard cap: 600 (the stop)
//   Core lines per slice, light route: 200 (with --light only)
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { coreLines, isCoreFile, readLimit, specsTouched } from "./core-lines.mjs";
import { LIST, parsePatterns, patternsAt, sensitivePaths } from "./security-paths.mjs";

/**
 * Prints one error line and exits 2.
 * @param {string} reason
 * @returns {never}
 */
function fail(reason) {
  process.stderr.write(`slice-size: ${reason}\n`);
  process.exit(2);
}

/**
 * Runs git in the current directory; its stderr is captured, never passed through.
 * @param {string[]} args
 * @returns {string}
 */
function git(args) {
  const r = spawnSync("git", args, { encoding: "utf8", stdio: "pipe" });
  if (r.error) fail(`git ${args[0]}: ${r.error.message}`);
  if (r.status !== 0) {
    const first = (r.stderr ?? "").trim().split("\n")[0] || `exit ${r.status}`;
    fail(`git ${args[0]} failed: ${first}`);
  }
  return r.stdout;
}

const MAIN = "origin/main";
let base = MAIN;
let light = false;
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--base" && args[i + 1] !== undefined) base = args[++i] ?? base;
  else if (arg === "--light") light = true;
  else fail(`unknown argument ${JSON.stringify(arg)} (usage: slice-size [--base <ref>] [--light])`);
}
if (base === "" || base.startsWith("-")) fail(`bad base ref ${JSON.stringify(base)}`);

const root = git(["rev-parse", "--show-toplevel"]).trim();
/** @type {string} */
let agentsMd;
try {
  agentsMd = readFileSync(join(root, "AGENTS.md"), "utf8");
} catch {
  fail(`cannot read ${join(root, "AGENTS.md")}`);
}
const target = readLimit(agentsMd, "Core lines per slice");
if (Number.isNaN(target)) fail("AGENTS.md Limits has no `Core lines per slice` row");
const cap = readLimit(agentsMd, "Core lines per slice, hard cap");
if (Number.isNaN(cap)) fail("AGENTS.md Limits has no `Core lines per slice, hard cap` row");
let lightLimit = NaN;
/** @type {string[]} */
let globs = [];
if (light) {
  lightLimit = readLimit(agentsMd, "Core lines per slice, light route");
  if (Number.isNaN(lightLimit)) {
    fail("AGENTS.md Limits has no `Core lines per slice, light route` row");
  }
  try {
    globs = parsePatterns(readFileSync(join(root, LIST), "utf8"));
  } catch {
    fail(`cannot read ${LIST}`);
  }
  if (globs.length === 0) fail(`${LIST} has no paths`);
}

const found = spawnSync("git", ["rev-parse", "--verify", "--quiet", `${base}^{commit}`], {
  stdio: "pipe",
});
if (found.status !== 0) fail(`base ref ${JSON.stringify(base)} not found`);
// From the merge base, so commits that landed on the base after the branch was cut don't count.
const from = git(["merge-base", base, "HEAD"]).trim();
const numstat = git(["-C", root, "diff", "-w", "--numstat", "--no-renames", "-z", from, "--"]);
const tracked = numstat
  .split("\0")
  .map((rec) => /^(?:-|\d+)\t(?:-|\d+)\t(.+)$/.exec(rec)?.[1])
  .filter((p) => p !== undefined);

const untracked = git(["-C", root, "ls-files", "--others", "--exclude-standard", "-z"])
  .split("\0")
  .filter((p) => p !== "");
let untrackedLines = 0;
for (const path of untracked) {
  if (!isCoreFile(path)) continue;
  /** @type {Buffer} */
  let data;
  try {
    data = readFileSync(join(root, path));
  } catch {
    continue;
  }
  if (data.includes(0)) continue; // binary
  let n = 0;
  for (const byte of data) if (byte === 0x0a) n++;
  if (data.length > 0 && data[data.length - 1] !== 0x0a) n++;
  untrackedLines += n;
}

const total = coreLines(numstat) + untrackedLines;
const specs = specsTouched([...tracked, ...untracked]);
let line = `slice-size: ${total} core lines (target ${target}, cap ${cap}), specs touched: ${specs.length ? specs.join(", ") : "none"}`;
if (total > cap) line += " — over cap";
else if (total > target) line += " — over target: say why it is one slice under Risks";
if (specs.length > 1) line += " — more than one spec";
let failed = total > cap || specs.length > 1;
if (light) {
  /** @param {string[]} a */
  const run = (...a) => git(a);
  globs.push(...patternsAt(from, run));
  if (base !== MAIN) globs.push(...patternsAt(git(["merge-base", MAIN, "HEAD"]).trim(), run));
  // Without -w, which can hide a whitespace-only change.
  const changed = git(["-C", root, "diff", "--name-only", "--no-renames", "-z", from, "--"]);
  // A file name may hold a newline; the output stays one line.
  const sensitive = sensitivePaths(
    [...new Set([...changed.split("\0").filter(Boolean), ...untracked])],
    globs,
  ).map((path) => path.replace(/\p{Cc}/gu, "?"));
  if (total > lightLimit) line += ` — over light limit ${lightLimit}`;
  if (sensitive.length > 0) line += ` — sensitive: ${sensitive.join(", ")}`;
  failed ||= total > lightLimit || sensitive.length > 0;
  if (!failed) line += " — light route ok";
}
process.stdout.write(`${line}\n`);
process.exit(failed ? 1 : 0);
