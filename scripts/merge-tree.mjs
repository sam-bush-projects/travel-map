// Simulates merges in memory with `git merge-tree --write-tree` (git 2.38 or later): no working
// tree, index or ref changes. Used by scripts/pr-conflicts.mjs and scripts/conflict-autofix.mjs
// (would these two conflict?) and scripts/handoffs.mjs (would this branch add anything?).
// Node built-ins only.
import { spawnSync } from "node:child_process";

/**
 * The git helpers, reporting errors through the calling script's own `fail`.
 * @param {(reason: string) => never} fail prints the error and exits
 */
export function mergeTools(fail) {
  /**
   * Runs git in the current directory; stderr is captured, never passed through.
   * @param {string[]} args
   * @returns {{ status: number, stdout: string, stderr: string }}
   */
  function git(args) {
    const r = spawnSync("git", args, { encoding: "utf8", stdio: "pipe" });
    if (r.error) fail(`git ${args[0]}: ${r.error.message}`);
    return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  }

  /**
   * Fails when git is older than 2.38, the first with `merge-tree --write-tree`.
   * @returns {void}
   */
  function requireMergeTree() {
    const version = /git version (\d+)\.(\d+)/.exec(git(["version"]).stdout);
    if (
      version &&
      (Number(version[1]) < 2 || (Number(version[1]) === 2 && Number(version[2]) < 38))
    ) {
      fail("needs git 2.38 or later");
    }
  }

  /**
   * Simulates merging `ref` into `base`.
   * @param {string} base
   * @param {string} ref
   * @returns {string[] | null} conflicted paths (de-duplicated), or null when it merges cleanly
   */
  function conflictPaths(base, ref) {
    const r = git(["merge-tree", "--write-tree", "--name-only", "--no-messages", base, ref]);
    if (r.status === 0) return null;
    if (r.status !== 1) {
      if (/usage:|unknown option/i.test(r.stderr)) fail("needs git 2.38 or later");
      fail(`git merge-tree failed: ${r.stderr.trim().split("\n")[0] || `exit ${r.status}`}`);
    }
    return [
      ...new Set(
        r.stdout
          .split("\n")
          .slice(1)
          .filter((line) => line !== ""),
      ),
    ];
  }

  /**
   * Whether merging `ref` into `base` would change nothing, as after a squash merge. A conflict
   * is a change. Unrelated histories are allowed: an orphan branch must not fail the caller.
   * @param {string} base
   * @param {string} baseTree the object ID of `base`'s tree
   * @param {string} ref
   * @returns {boolean}
   */
  function addsNothing(base, baseTree, ref) {
    const r = git(["merge-tree", "--write-tree", "--allow-unrelated-histories", base, ref]);
    if (r.status === 1) return false;
    if (r.status !== 0) {
      fail(`git merge-tree failed: ${r.stderr.trim().split("\n")[0] || `exit ${r.status}`}`);
    }
    return r.stdout.split("\n")[0] === baseTree;
  }

  return { git, requireMergeTree, conflictPaths, addsNothing };
}
