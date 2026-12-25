// Lists the open PRs that conflict with origin/main and may be fixed, for conflict-autofix.yml:
// `pnpm conflict:autofix --list [--only <n>] < prs.json`. Stdin is GitHub's list of open PRs; each
// PR's head must already be fetched as refs/remotes/origin/pr/<n>. Changes no working tree or ref.
// Prints [{"number", "branch", "files"}], oldest PR first, with notes on stderr. Exits 0, or 2 on an
// error (one `conflict-autofix:` line on stderr, nothing on stdout). Node built-ins only.
import { readFileSync } from "node:fs";
import { mergeTools } from "./merge-tree.mjs";

const MAX_PRS = 5; // per run; AGENTS.md Limits has the same number
const SKIP_LABELS = ["conflict-autofix-failed", "no-conflict-autofix"];
/** The branch name goes into Claude's prompt and tool allowlist, so only plain names pass. */
const SAFE_BRANCH = /^(?!refs\/)[A-Za-z0-9][A-Za-z0-9._/-]*$/;

/**
 * Prints one error line and exits 2.
 * @param {string} reason
 * @returns {never}
 */
function fail(reason) {
  process.stderr.write(`conflict-autofix: ${reason}\n`);
  process.exit(2);
}

const { git, requireMergeTree, conflictPaths } = mergeTools(fail);

/**
 * Why a PR may not be fixed, or null.
 * @param {any} pr one entry of GitHub's pull request list
 * @param {number | undefined} only the `--only` PR, which may be a draft
 * @returns {string | null}
 */
function skipReason(pr, only) {
  if (only !== undefined && pr.number !== only) return `not PR ${only}`;
  if (pr.head.repo?.full_name !== pr.base.repo.full_name) return "from a fork"; // null if deleted
  if (pr.draft && only === undefined) return "draft";
  const label = SKIP_LABELS.find((name) => pr.labels.some((l) => l.name === name));
  if (label) return `labelled ${label}`;
  if (!SAFE_BRANCH.test(pr.head.ref)) return "unsafe characters in the branch name";
  return null;
}

let list = false;
/** @type {number | undefined} */
let only;
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--list") {
    list = true;
  } else if (argv[i] === "--only") {
    const value = argv[++i] ?? "";
    if (!/^[1-9]\d*$/.test(value)) fail("--only needs a PR number");
    only = Number(value);
  } else {
    fail(`unknown argument ${JSON.stringify(argv[i])}`);
  }
}
if (!list) fail("usage: conflict-autofix --list [--only <n>] < prs.json");
requireMergeTree();

/** @type {{ number: number, reason: string | null, branch: string }[]} */
let prs;
try {
  prs = JSON.parse(readFileSync(0, "utf8"))
    .map((pr) => ({ number: pr.number, reason: skipReason(pr, only), branch: pr.head.ref }))
    .sort((a, b) => a.number - b.number);
} catch {
  fail("stdin is not a JSON array of pull requests");
}

/** Held back until the end, so an error prints exactly one line. @type {string[]} */
const notes = [];
const found = [];
for (const { number, reason, branch } of prs) {
  if (reason) {
    notes.push(`PR ${number} skipped: ${reason}`);
    continue;
  }
  const ref = `refs/remotes/origin/pr/${number}`;
  if (git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).status !== 0) {
    fail(`missing ref ${ref}`);
  }
  const files = conflictPaths("origin/main", ref);
  if (files) found.push({ number, branch, files });
}
if (found.length > MAX_PRS) {
  notes.push(`${found.length - MAX_PRS} more conflicting PRs left for the next run`);
}
process.stderr.write(notes.map((note) => `conflict-autofix: ${note}\n`).join(""));
process.stdout.write(`${JSON.stringify(found.slice(0, MAX_PRS))}\n`);
