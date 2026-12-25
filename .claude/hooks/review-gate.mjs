// review-gate (PreToolUse: Bash).
// Denies `git push` when a pushed source is behind `origin/main` (local ref, no
// fetch), or unless the tree being pushed has a record from a passing in-session
// review (written by review-record). Fails closed. Not a security boundary.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fromCommandName, gitSubcommand, parseCommands } from "./lib/shell.mjs";
import { isMain, runGuard } from "./lib/protocol.mjs";

/** @typedef {import("./lib/protocol.mjs").HookInput} HookInput */

/**
 * @param {string} cwd
 * @param {string[]} args
 */
function runGit(cwd, args) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")),
  );
  return spawnSync("git", args, { cwd, env, encoding: "utf8" });
}

/**
 * @param {string} cwd
 * @param {string[]} args
 */
function git(cwd, args) {
  const r = runGit(cwd, args);
  if (r.status !== 0) throw new Error(`git ${args[0]}: ${(r.stderr ?? "").trim()}`);
  return r.stdout.trim();
}

/** The branch every pushed source must contain. */
const MAIN_REF = "origin/main";

/**
 * Whether `src` contains `origin/main`. Throws (fails closed) when git can't
 * tell, for example when there is no `origin/main` ref.
 * @param {string} top
 * @param {string} src
 */
function containsMain(top, src) {
  const r = runGit(top, ["merge-base", "--is-ancestor", MAIN_REF, src]);
  if (r.status === 0) return true;
  if (r.status === 1) return false;
  throw new Error(
    `git merge-base --is-ancestor ${MAIN_REF} ${src}: ${(r.stderr ?? "").trim() || `exit ${r.status}`}; ` +
      `run git fetch origin main so ${MAIN_REF} exists`,
  );
}

/** Flags that push more than one ref. */
const MANY_REFS = ["--all", "--branches", "--mirror", "--tags"];

/**
 * The source refs a `git push` pushes: HEAD without a refspec, else each
 * source. Deletions (`:dst`, `--delete`, `-d`) push no content.
 * @param {string[]} args Arguments after `push`.
 */
function pushSources(args) {
  /** @type {string[]} */
  const positional = [];
  let deleting = false;
  for (let j = 0; j < args.length; j++) {
    const a = /** @type {string} */ (args[j]);
    if (a === "--") {
      positional.push(...args.slice(j + 1));
      break;
    }
    if (a === "--delete" || /^-[nfuqv46]*d[nfuqv46]*$/.test(a)) deleting = true;
    if (a.startsWith("-")) {
      if (["--repo", "--receive-pack", "--exec", "--push-option", "-o"].includes(a)) j++;
      continue;
    }
    positional.push(a);
  }
  const refspecs = positional.slice(1);
  if (deleting) return [];
  if (refspecs.length === 0) return ["HEAD"];
  return refspecs.map((r) => r.replace(/^\+/, "").split(":")[0] ?? "").filter((src) => src !== "");
}

/**
 * The directory git runs in after its global options (`-C <dir>`, applied in turn).
 * @param {string[]} args Arguments after `git`.
 * @param {string} cwd
 */
function gitDir(args, cwd) {
  let dir = cwd;
  for (let j = 0; j < args.length && /** @type {string} */ (args[j]).startsWith("-"); j++) {
    const opt = /** @type {string} */ (args[j]);
    if (/^--(git-dir|work-tree)/.test(opt)) throw new Error(`${opt} is not supported`);
    if (opt === "-C") dir = resolve(dir, args[++j] ?? "");
    else if (["-c", "--namespace"].includes(opt)) j++;
  }
  return dir;
}

/**
 * Decides one PreToolUse call.
 * @param {HookInput} input
 * @returns {{ allow: boolean, reason?: string }}
 */
export function decide(input) {
  if (input.tool_name !== "Bash") return { allow: true };
  const command = input.tool_input?.command;
  if (typeof command !== "string") throw new Error("tool_input.command is not a string");

  /** The directory the next command runs in; null after a `cd` it can't follow. */
  let cwd = /** @type {string | null} */ (input.cwd ?? process.cwd());
  for (const words of parseCommands(command)) {
    const [name, ...args] = fromCommandName(words.filter((w) => !w.redirect).map((w) => w.text));
    if (name === "cd") {
      cwd =
        cwd !== null && args.length === 1 && args[0] !== "-" ? resolve(cwd, args[0] ?? "") : null;
      continue;
    }
    if (name?.split("/").pop() !== "git") continue;
    const sub = gitSubcommand(args);
    if (sub[0] !== "push") continue;
    if (cwd === null) throw new Error("cd to a directory the guard cannot follow");

    const many = sub.find((a) => MANY_REFS.includes(a));
    if (many) {
      return {
        allow: false,
        reason:
          `review-gate: denied: git push ${many} pushes more than one ref, and each needs its own review: ` +
          "push one branch (git push origin <branch>).",
      };
    }
    const sources = pushSources(sub.slice(1));
    if (sources.length === 0) continue;
    const top = git(gitDir(args, cwd), ["rev-parse", "--show-toplevel"]);
    for (const src of sources) {
      if (!containsMain(top, src)) {
        return {
          allow: false,
          reason:
            `review-gate: denied: ${src} is behind ${MAIN_REF}. ` +
            "Run git fetch origin main and git merge --no-edit origin/main, resolve any conflicts, " +
            "run pnpm check, review again, and push again.",
        };
      }
    }
    for (const src of sources) {
      const tree = git(top, ["rev-parse", `${src}^{tree}`]);
      if (!existsSync(join(top, ".claude", "reviews", `${tree}.json`))) {
        return {
          allow: false,
          reason:
            `review-gate: denied: no passing in-session review of the content you are pushing (tree ${tree.slice(0, 7)}). ` +
            "Run the reviewer subagent with only the spec path and the base ref, fix any blocking findings, commit, and push again.",
        };
      }
    }
  }
  return { allow: true };
}

if (isMain(import.meta.url)) await runGuard("review-gate", decide);
