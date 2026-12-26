// Guards the refactor step: `pnpm refactor:check --start | <tree> | --undo <tree>`.
// `--start` prints the hash of the working tree (untracked files included). `<tree>` compares
// that snapshot with the tree now; `--undo <tree>` puts the files back to it, leaving the
// index and ignored files alone. Exits 0 when fine, 1 when a protected file (test, fixture,
// spec, dependency manifest) changed, 2 on an error (one `refactor-check:` line on stderr).
// Blind spot: a file that git ignores is in neither snapshot, so its changes are not reported.
// Node built-ins only.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { snapshotTree } from "../.claude/hooks/review-record.mjs";
import { LOCKFILES } from "./core-lines.mjs";

const USAGE = "usage: refactor-check --start | <tree> | --undo <tree>";
const MANIFESTS = ["package.json", "pnpm-workspace.yaml", ...LOCKFILES];

/**
 * Runs git with no inherited GIT_* variables, as `snapshotTree()` does, so both use one repo.
 * @param {string} cwd
 * @param {string[]} args
 * @param {Record<string, string>} [env]
 */
function git(cwd, args, env = {}) {
  const own = Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_"));
  const r = spawnSync("git", args, {
    cwd,
    env: { ...Object.fromEntries(own), ...env },
    encoding: "utf8",
    stdio: "pipe",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error) throw r.error;
  if (r.status !== 0) {
    const first = (r.stderr ?? "").trim().split("\n")[0] || `exit ${r.status}`;
    throw new Error(`git ${args[0]} failed: ${first}`);
  }
  return r.stdout;
}

/** @param {string} path Repo-relative, `/`-separated. */
function isProtected(path) {
  const folders = path.split("/");
  const name = folders.pop() ?? "";
  return (
    /\.(test|spec)\./.test(name) ||
    folders.includes("test") ||
    path.startsWith("docs/specs/") ||
    MANIFESTS.includes(name)
  );
}

/**
 * The files that differ between `tree` and the working tree now.
 * @param {string} tree
 */
function changes(tree) {
  const { top, tree: now } = snapshotTree(process.cwd());
  const fields = git(top, ["diff-tree", "-r", "--no-renames", "--name-status", "-z", tree, now])
    .split("\0")
    .filter((f) => f !== "");
  const files = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    files.push({ added: fields[i] === "A", path: fields[i + 1] ?? "" });
  }
  return { top, now, files };
}

/**
 * Removes a file and the folders that leaves empty.
 * @param {string} top
 * @param {string} path
 */
function remove(top, path) {
  rmSync(join(top, path), { force: true });
  for (let dir = dirname(path); dir !== "."; dir = dirname(dir)) {
    try {
      rmdirSync(join(top, dir));
    } catch {
      return;
    }
  }
}

/** @param {string} tree */
function undo(tree) {
  const dir = mkdtempSync(join(tmpdir(), "refactor-index-"));
  const done = new Set();
  /** @type {string[]} */
  const failed = [];
  try {
    const env = { GIT_INDEX_FILE: join(dir, "index") };
    // Ignore rules go back first: a changed .gitignore must not make an ignored file look added.
    for (const rulesFirst of [true, false]) {
      const { top, files } = changes(tree);
      git(top, ["read-tree", tree], env);
      for (const { added, path } of files) {
        if (rulesFirst && added && !/(^|\/)\.gitignore$/.test(path)) continue;
        try {
          if (added) remove(top, path);
          else git(top, ["checkout-index", "-f", "--", path], env);
          done.add(path);
        } catch {
          failed.push(path);
        }
      }
      if (failed.length) break; // the ignore rules may be wrong, so remove nothing
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const left = changes(tree);
  if (failed.length || left.now !== tree) {
    const paths = [...new Set([...failed, ...left.files.map((f) => f.path)])];
    throw new Error(`could not restore ${paths.join(", ")}`);
  }
  process.stdout.write(`refactor-check: restored ${done.size} files\n`);
}

/** @param {string} tree */
function compare(tree) {
  const { top, now, files } = changes(tree);
  const bad = files.filter((f) => isProtected(f.path));
  if (bad.length) {
    for (const { path } of bad) {
      process.stdout.write(`refactor-check: protected file changed: ${path}\n`);
    }
    process.exitCode = 1;
    return;
  }
  let added = 0;
  let deleted = 0;
  const numstat = git(top, ["diff-tree", "-r", "--no-renames", "--numstat", "-z", tree, now]);
  for (const record of numstat.split("\0")) {
    const match = /^(\d+)\t(\d+)\t/.exec(record); // binary files (`-`) count no lines
    if (!match) continue;
    added += Number(match[1]);
    deleted += Number(match[2]);
  }
  process.stdout.write(`refactor-check: ${files.length} files changed, +${added} -${deleted}\n`);
}

/** @param {string} hash */
function checkTree(hash) {
  const isHash = /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(hash);
  if (!isHash || git(process.cwd(), ["cat-file", "-t", hash]).trim() !== "tree") {
    throw new Error(`not a tree hash: ${JSON.stringify(hash)}`);
  }
  return hash;
}

try {
  const [first, second, ...rest] = process.argv.slice(2);
  if (first === "--start" && second === undefined) {
    process.stdout.write(`${snapshotTree(process.cwd()).tree}\n`);
  } else if (first === "--undo" && second !== undefined && rest.length === 0) {
    undo(checkTree(second));
  } else if (first !== undefined && !first.startsWith("-") && second === undefined) {
    compare(checkTree(first));
  } else {
    throw new Error(USAGE);
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`refactor-check: ${message.trim().split("\n")[0]}\n`);
  process.exitCode = 2;
}
