// Finds conflicts between this branch and other open PRs: `pnpm pr:conflicts [--head <ref>] <ref>...`.
// Each <ref> is an open PR's head (fetched as refs/remotes/origin/pr/<n>, shown as #<n>; any other
// ref is shown by name). Merges are simulated in memory with `git merge-tree --write-tree`
// (git 2.38 or later): no working tree, index or ref changes.
//
// For each ref: skip it if it is already in --head; report and skip it if it conflicts with
// origin/main (GitHub shows that one); otherwise check it against --head (default HEAD).
// Prints to stdout and exits 0 (no conflicts, or no refs), 1 (conflicts), or 2 on an error
// (one `pr-conflicts:` line on stderr, nothing on stdout).
// `--all --json <ref>...` (used by .github/workflows/pr-conflicts.yml) checks every pair instead:
// each ref against origin/main once (a conflicting one sits out of the pairs), then each pair,
// skipping stacked PRs (one contains the other). Prints {"mainConflicts": [key], "comments":
// {key: Markdown body}}; the key is the PR number for origin/pr/<n>, else the ref name. Exit 0, or 2.
// Paths with special characters come back quoted by git (core.quotePath); they are shown as is.
// The git calls live in scripts/merge-tree.mjs. Node built-ins only.
import { mergeTools } from "./merge-tree.mjs";

/**
 * Prints one error line and exits 2.
 * @param {string} reason
 * @returns {never}
 */
function fail(reason) {
  process.stderr.write(`pr-conflicts: ${reason}\n`);
  process.exit(2);
}

const { git, requireMergeTree, conflictPaths } = mergeTools(fail);

/**
 * How a ref is shown: `#<n>` for a PR ref, else its name.
 * @param {string} ref
 * @returns {string}
 */
function display(ref) {
  const m = /^(?:refs\/remotes\/)?origin\/pr\/(\d+)$/.exec(ref);
  return m ? `#${m[1]}` : ref;
}

/**
 * JSON key of a ref: the PR number for a PR ref, else its name.
 * @param {string} ref
 * @returns {string}
 */
function key(ref) {
  const m = /^(?:refs\/remotes\/)?origin\/pr\/(\d+)$/.exec(ref);
  return m ? m[1] : ref;
}

/**
 * @param {string} text
 * @returns {string} text safe in a Markdown table cell
 */
const cell = (text) => text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|");

let head = "HEAD";
let all = false;
let json = false;
let headGiven = false;
/** @type {string[]} */
const refs = [];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (arg === "--head") {
    const value = argv[++i];
    if (!value) fail("--head needs a ref");
    head = value;
    headGiven = true;
  } else if (arg === "--all") {
    all = true;
  } else if (arg === "--json") {
    json = true;
  } else if (arg.startsWith("-")) {
    fail(`unknown option ${arg}`);
  } else {
    refs.push(arg);
  }
}

if (all !== json) fail("--all and --json go together");
if (all && headGiven) fail("--all does not take --head");

requireMergeTree();

if (refs.length === 0) {
  if (all) {
    process.stdout.write(`${JSON.stringify({ mainConflicts: [], comments: {} })}\n`);
    process.exit(0);
  }
  process.stdout.write("pr-conflicts: no open PRs to check\n");
  process.exit(0);
}

for (const ref of all ? ["origin/main", ...refs] : [head, "origin/main", ...refs]) {
  if (git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).status !== 0) {
    fail(`unknown ref ${ref}`);
  }
}

if (all) {
  /** @type {string[]} */
  const mainConflicts = [];
  /** @type {string[]} */
  const live = [];
  for (const ref of refs) {
    if (conflictPaths("origin/main", ref)) mainConflicts.push(key(ref));
    else live.push(ref);
  }
  /** @type {Map<string, Map<string, string[]>>} key -> other ref -> paths */
  const found = new Map();
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const [a, b] = [live[i], live[j]];
      let stacked = false;
      for (const [x, y] of [
        [a, b],
        [b, a],
      ]) {
        const r = git(["merge-base", "--is-ancestor", x, y]);
        if (r.status > 1) fail(`git merge-base failed: ${r.stderr.trim().split("\n")[0]}`);
        if (r.status === 0) stacked = true;
      }
      const paths = stacked ? null : conflictPaths(a, b);
      if (!paths) continue;
      for (const [x, y] of [
        [a, b],
        [b, a],
      ]) {
        const k = key(x);
        found.set(k, (found.get(k) ?? new Map()).set(y, paths));
      }
    }
  }
  /** @type {Record<string, string>} */
  const comments = {};
  for (const ref of live) {
    const others = found.get(key(ref));
    if (!others) continue;
    const rows = refs
      .filter((o) => others.has(o))
      .map((o) => `| ${cell(display(o))} | ${cell((others.get(o) ?? []).join(", "))} |`);
    comments[key(ref)] = [
      "<!-- pr-conflicts -->",
      "",
      "| PR | Files |",
      "| --- | --- |",
      ...rows,
      "",
      "Whichever PR merges second needs main merged again (open-pr step 11).",
    ].join("\n");
  }
  process.stdout.write(`${JSON.stringify({ mainConflicts, comments })}\n`);
  process.exit(0);
}

let out = "";
let checked = 0;
let conflicting = 0;
for (const ref of refs) {
  const name = display(ref);
  const inHead = git(["merge-base", "--is-ancestor", ref, head]);
  if (inHead.status === 0) continue;
  if (inHead.status !== 1) fail(`git merge-base failed: ${inHead.stderr.trim().split("\n")[0]}`);
  if (conflictPaths("origin/main", ref)) {
    out += `pr-conflicts: ${name} conflicts with origin/main (GitHub shows it), skipped\n`;
    continue;
  }
  checked++;
  const paths = conflictPaths(head, ref);
  if (paths) {
    conflicting++;
    out += `pr-conflicts: HEAD conflicts with ${name} in ${paths.join(", ")}\n`;
  }
}

out +=
  conflicting > 0
    ? `pr-conflicts: ${conflicting} of ${checked} open PRs conflict with HEAD\n`
    : `pr-conflicts: no conflicts with ${checked} open PRs\n`;
process.stdout.write(out);
process.exit(conflicting > 0 ? 1 : 0);
