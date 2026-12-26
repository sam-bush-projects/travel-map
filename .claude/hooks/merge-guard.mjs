// merge-guard (PreToolUse: Bash).
// Denies merging, enabling auto-merge, adding to the merge queue, approving,
// pushing to main and force-pushing. Looks only at commands in command position;
// quoted text and heredoc bodies are ignored. Fails closed. Not a security boundary.
import { spawnSync } from "node:child_process";
import { fromCommandName, gitSubcommand, parseCommands } from "./lib/shell.mjs";
import { isMain, runGuard } from "./lib/protocol.mjs";

/** @typedef {import("./lib/protocol.mjs").HookInput} HookInput */
/** @typedef {"merge" | "auto-merge" | "queue" | "approve" | "push-to-main" | "force-push"} Kind */
/**
 * @typedef {object} MergeVerdict
 * @property {boolean} allow
 * @property {Kind} [kind]
 * @property {string} [reason]
 */
/**
 * @typedef {object} DecideOptions
 * @property {string} [currentBranch] The checked-out branch. Read with git from `input.cwd` when omitted.
 */

const NOT_A_BOUNDARY =
  " Hooks are not a security boundary: if this is a false positive, ask the human (see the " +
  "Hooks section of AGENTS.md).";
const SUFFIX = ` A human does this, never the agent (AGENTS.md Boundaries).${NOT_A_BOUNDARY}`;
/** For the kinds an agent has an allowed route to. */
const QUEUE_SUFFIX =
  " An agent queues only with `pnpm pr:queue <n>`: its own PR once every check is green, any " +
  `other only when the human asked for that PR (AGENTS.md, Merge queue).${NOT_A_BOUNDARY}`;

/** The deny message for each kind. */
export const MESSAGES = /** @type {const} */ ({
  merge: `merge-guard: denied: merging a pull request.${QUEUE_SUFFIX}`,
  "auto-merge": `merge-guard: denied: enabling auto-merge on a pull request.${QUEUE_SUFFIX}`,
  queue: `merge-guard: denied: adding a pull request to the merge queue directly.${QUEUE_SUFFIX}`,
  approve: `merge-guard: denied: approving a pull request.${SUFFIX}`,
  "push-to-main": `merge-guard: denied: pushing to main or master. Push a branch and open a PR.${SUFFIX}`,
  "force-push": `merge-guard: denied: force-pushing (--force, -f, --force-with-lease, --force-if-includes or a + refspec).${SUFFIX}`,
});

/** Patterns in `gh api` arguments, most specific kind first. */
const API_PATTERNS = /** @type {Array<[Kind, RegExp]>} */ ([
  ["auto-merge", /\/auto_merge\b|enablePullRequestAutoMerge/],
  ["queue", /enqueuePullRequest/],
  ["merge", /\/pulls\/\d+\/merge\b|mergePullRequest/],
  ["approve", /\bevent\s*[=:]\s*"?APPROVE\b/],
]);

/**
 * @param {string} branch
 */
const isMainBranch = (branch) => {
  const name = branch.replace(/^refs\/heads\//, "");
  return name === "main" || name === "master";
};

/**
 * Checks `git push <args>`.
 * @param {string[]} args
 * @param {() => string} currentBranch
 * @returns {Kind | undefined}
 */
function checkPush(args, currentBranch) {
  /** @type {string[]} */
  const positional = [];
  let force = false;
  for (let j = 0; j < args.length; j++) {
    const a = /** @type {string} */ (args[j]);
    if (a === "--") {
      positional.push(...args.slice(j + 1));
      break;
    }
    if (a.startsWith("--")) {
      const name = a.split("=")[0];
      if (name === "--force" || name === "--force-with-lease" || name === "--force-if-includes")
        force = true;
      else if (
        !a.includes("=") &&
        ["--repo", "--receive-pack", "--exec", "--push-option"].includes(name ?? "")
      )
        j++;
      continue;
    }
    if (a.startsWith("-") && a.length > 1) {
      for (const flag of a.slice(1)) {
        if (flag === "f") force = true;
        if (flag === "o") {
          if (a.endsWith("o")) j++; // `-o <option>`; `-ofoo` carries its value
          break;
        }
      }
      continue;
    }
    positional.push(a);
  }

  const refspecs = positional.slice(1);
  if (force || refspecs.some((r) => r.startsWith("+"))) return "force-push";
  if (refspecs.length === 0) return isMainBranch(currentBranch()) ? "push-to-main" : undefined;
  for (const refspec of refspecs) {
    const colon = refspec.lastIndexOf(":");
    let target = colon === -1 ? refspec : refspec.slice(colon + 1);
    if (target === "HEAD") target = currentBranch();
    if (isMainBranch(target)) return "push-to-main";
  }
  return undefined;
}

/** gh flags before a subcommand that take a value in the next word. */
const GH_VALUE_FLAGS = new Set(["-R", "--repo", "--hostname"]);

/**
 * The gh arguments from the next subcommand on: flags such as `-R <repo>`,
 * `--repo <repo>` and `--repo=<repo>` are skipped, like git's `-C`. gh takes
 * them before `pr` and between `pr` and `merge`.
 * @param {string[]} args
 */
function skipGhFlags(args) {
  let j = 0;
  while (j < args.length) {
    const a = /** @type {string} */ (args[j]);
    if (a === "--") return args.slice(j + 1);
    if (!a.startsWith("-") || a === "-") break;
    j += GH_VALUE_FLAGS.has(a) ? 2 : 1;
  }
  return args.slice(j);
}

/**
 * Checks `gh <args>`, with global flags already skipped.
 * @param {string[]} args
 * @returns {Kind | undefined}
 */
function checkGh(args) {
  const [sub, ...rest] = args[0] === "pr" ? skipGhFlags(args.slice(1)) : [];
  if (sub === "merge") {
    return rest.some((a) => a === "--auto" || a.startsWith("--auto=")) ? "auto-merge" : "merge";
  }
  if (sub === "review") {
    return rest.some((a) => a === "--approve" || a === "-a") ? "approve" : undefined;
  }
  if (args[0] === "api") {
    for (const [kind, pattern] of API_PATTERNS) {
      if (args.some((a) => pattern.test(a))) return kind;
    }
  }
  return undefined;
}

/**
 * Checks one simple command.
 * @param {string[]} words
 * @param {() => string} currentBranch
 * @returns {Kind | undefined}
 */
function checkCommand(words, currentBranch) {
  const [name, ...args] = fromCommandName(words);
  if (name === undefined) return undefined;
  const program = name.split("/").pop();

  if (program === "gh") return checkGh(skipGhFlags(args));

  if (program === "git") {
    const sub = gitSubcommand(args);
    if (sub[0] === "push") return checkPush(sub.slice(1), currentBranch);
  }
  return undefined;
}

/**
 * The branch checked out in `cwd`, from git.
 * @param {string | undefined} cwd
 */
function gitBranch(cwd) {
  const result = spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
    cwd: cwd ?? process.cwd(),
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`cannot read the current branch: ${(result.stderr ?? "").trim()}`);
  }
  return result.stdout.trim();
}

/**
 * Decides one PreToolUse call.
 * @param {HookInput} input
 * @param {DecideOptions} [options]
 * @returns {MergeVerdict}
 */
export function decide(input, options = {}) {
  if (input.tool_name !== "Bash") return { allow: true };
  const command = input.tool_input?.command;
  if (typeof command !== "string") throw new Error("tool_input.command is not a string");

  /** @type {string | undefined} */
  let branch = options.currentBranch;
  const currentBranch = () => (branch ??= gitBranch(input.cwd));

  for (const words of parseCommands(command)) {
    const kind = checkCommand(
      words.filter((w) => !w.redirect).map((w) => w.text),
      currentBranch,
    );
    if (kind) return { allow: false, kind, reason: MESSAGES[kind] };
  }
  return { allow: true };
}

if (isMain(import.meta.url)) await runGuard("merge-guard", decide);
