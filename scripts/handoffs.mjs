// Lists the open handoffs with the next action of each, and the cleanup that is due:
// `pnpm handoffs` (spec: docs/specs/usage-handoff.md). Used by the `resume` skill. A handoff is
// `docs/handoffs/*.md` (not `_template.md`) in the working tree; it is open unless its spec is
// `implemented` or `superseded`. Prints one `open:` line per open handoff, sorted by file name,
// or `handoffs: nothing to pick up`. Then one `cleanup:` line per finished handoff, per local
// branch that would change nothing if merged into origin/main (not `main` or the current one),
// and per worktree under `.claude/worktrees/` on such a branch, or `handoffs: nothing to clean
// up`. Read-only, never fetches. Exits 0; 1 on a git error (one `handoffs:` line on stderr,
// nothing on stdout). Node built-ins only.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { mergeTools } from "./merge-tree.mjs";

/** @type {(reason: string) => never} */
const fail = (reason) => {
  process.stderr.write(`handoffs: ${reason}\n`);
  process.exit(1);
};
const { git, requireMergeTree, addsNothing } = mergeTools(fail);

/**
 * Git's output, or a failure with the first line of its error.
 * @param {string[]} args
 */
function gitOutput(...args) {
  const r = git(args);
  if (r.status !== 0) fail(r.stderr.trim().split("\n")[0] || `git exit ${r.status}`);
  // Only the end: `%(HEAD)` starts a line with a space.
  return r.stdout.trimEnd();
}

/**
 * A frontmatter value without its trailing `# comment`, or "".
 * @param {string} text
 * @param {string} key
 */
function frontmatter(text, key) {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  const value = new RegExp(`^${key}:(.*)$`, "m").exec(block)?.[1] ?? "";
  return value.replace(/\s#.*$/, "").trim();
}

/**
 * The lines under `## <heading>`, up to the next `##` heading, as `checkHandoffs()` reads it.
 * @param {string} text
 * @param {string} heading
 */
function section(text, heading) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.trimEnd() === `## ${heading}`);
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^## /.test(l));
  return end < 0 ? rest : rest.slice(0, end);
}

/**
 * The first slice that is not merged, with its state.
 * @param {string} text
 */
function nextSlice(text) {
  const [header = [], , ...rows] = section(text, "Slices")
    .filter((l) => l.startsWith("|"))
    .map((l) => l.split("|").map((cell) => cell.trim()));
  if (rows.length === 0) return "no slices";
  const row = rows.find((r) => r[header.indexOf("State")] !== "merged");
  if (!row) return "all slices merged";
  return `slice ${row[header.indexOf("#")]} ${row[header.indexOf("State")]}`;
}

/** The `cleanup:` lines for merged local branches, then for the worktrees on them. */
function mergedCleanup() {
  requireMergeTree();
  const base = "refs/remotes/origin/main";
  // Checked here: with no other branch, nothing else would notice that it is missing.
  const verified = git(["rev-parse", "--verify", "--quiet", `${base}^{tree}`]);
  if (verified.status !== 0) fail("origin/main not found; run git fetch origin main");
  const baseTree = verified.stdout.trim();
  // `%(HEAD)` is `*` for the current branch. Full ref names: short ones can be ambiguous.
  const merged = gitOutput("for-each-ref", "--format=%(HEAD)%(refname)", "refs/heads")
    .split("\n")
    .filter((l) => l.startsWith(" "))
    .map((l) => l.slice(1))
    .filter((ref) => ref !== "refs/heads/main" && addsNothing(base, baseTree, ref));
  const name = (/** @type {string} */ ref) => ref.slice("refs/heads/".length);
  const lines = merged.map((ref) => `cleanup: branch ${name(ref)} (merged into origin/main)`);

  // The first entry is the main worktree, also when run from a linked one.
  const worktrees = gitOutput("worktree", "list", "--porcelain")
    .split("\n\n")
    .map((entry) => ({
      path: /^worktree (.*)$/m.exec(entry)?.[1] ?? "",
      ref: /^branch (.*)$/m.exec(entry)?.[1] ?? "",
    }));
  const ours = `${worktrees[0]?.path}/.claude/worktrees/`;
  for (const { path, ref } of worktrees) {
    if (path.startsWith(ours) && merged.includes(ref)) {
      lines.push(`cleanup: worktree ${path} (branch ${name(ref)} merged)`);
    }
  }
  return lines;
}

// The repo root, so the script also works from a subfolder.
const root = gitOutput("rev-parse", "--show-toplevel");
const dir = join(root, "docs/handoffs");
const files = existsSync(dir)
  ? readdirSync(dir).filter((f) => f.endsWith(".md") && f !== "_template.md")
  : [];
const open = [];
const cleanup = [];
for (const file of files.sort()) {
  const text = readFileSync(join(dir, file), "utf8");
  const spec = frontmatter(text, "spec");
  const specPath = join(root, spec);
  const hasSpec = spec !== "none" && spec !== "";
  if (hasSpec && existsSync(specPath)) {
    const status = frontmatter(readFileSync(specPath, "utf8"), "status");
    if (status === "implemented" || status === "superseded") {
      cleanup.push(`cleanup: docs/handoffs/${file} (spec ${status})`);
      continue;
    }
  }
  const slice = hasSpec ? nextSlice(text) : "no slices";
  const now = /^Now:[ \t]*(\S.*)$/m.exec(section(text, "Next session").join("\n"))?.[1] ?? "none";
  open.push(`open: docs/handoffs/${file} · ${slice} · Now: ${now.trim()}`);
}
// Everything is computed before anything is printed, so a failure prints only its own line.
cleanup.push(...mergedCleanup());
console.log(open.length > 0 ? open.join("\n") : "handoffs: nothing to pick up");
console.log(cleanup.length > 0 ? cleanup.join("\n") : "handoffs: nothing to clean up");
