import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { repoRoot } from "../src/repo.js";

const SCRIPT = join(repoRoot, "scripts/conflict-autofix.mjs");
const INDEX = "docs/specs/README.md";
const tmpDirs: string[] = [];
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A temp SHA-256 repo: origin/main and every `origin/pr/<n>` edit the same line, but PR 2 edits b.md. */
function makeRepo(prs: number[]) {
  const dir = mkdtempSync(join(tmpdir(), "conflict-autofix-"));
  tmpDirs.push(dir);
  const id = ["user.name=harness", "user.email=harness@example.invalid", "commit.gpgsign=false"];
  const opts = { cwd: dir, env: cleanEnv(), encoding: "utf8" } as const;
  const git = (...args: string[]): string => {
    const r = spawnSync("git", [...id.flatMap((c) => ["-c", c]), ...args], opts);
    expect(r.status, `git ${args.join(" ")}: ${r.stderr}`).toBe(0);
    return r.stdout.trim();
  };
  const commit = (path: string, text: string) => {
    writeFileSync(join(dir, path), `${text}\n`);
    git("add", "-A");
    git("commit", "-q", "--no-verify", "-m", text);
  };
  git("init", "-q", "-b", "main", "--object-format=sha256");
  mkdirSync(join(dir, "docs/specs"), { recursive: true });
  commit(INDEX, "base");
  const base = git("rev-parse", "HEAD");
  commit(INDEX, "main");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  for (const n of prs) {
    git("checkout", "-q", "--detach", base);
    commit(n === 2 ? "b.md" : INDEX, `pr ${n}`);
    git("update-ref", `refs/remotes/origin/pr/${n}`, "HEAD");
  }
  git("checkout", "-q", "main");
  return { dir, git };
}

/** One PR as `gh api repos/{owner}/{repo}/pulls` returns it, cut to the fields that matter. */
const pr = (
  number: number,
  o: { draft?: boolean; label?: string; from?: string; ref?: string } = {},
) => ({
  number,
  draft: o.draft ?? false,
  labels: o.label ? [{ name: o.label }] : [],
  head: { ref: o.ref ?? `claude/pr-${number}`, repo: { full_name: o.from ?? "acme/widgets" } },
  base: { ref: "main", repo: { full_name: "acme/widgets" } },
});
const FIVE = [
  pr(5, { from: "stranger/widgets" }),
  pr(4, { label: "conflict-autofix-failed" }),
  pr(3, { draft: true }),
  pr(2),
  pr(1),
];

function run(dir: string, input: string | object[], ...args: string[]) {
  expect(existsSync(SCRIPT), "scripts/conflict-autofix.mjs exists").toBe(true);
  const stdin = typeof input === "string" ? input : JSON.stringify(input);
  const opts = { cwd: dir, env: cleanEnv(), encoding: "utf8", input: stdin } as const;
  const r = spawnSync(process.execPath, [SCRIPT, "--list", ...args], opts);
  const list = () => (JSON.parse(r.stdout) as { number: number }[]).map((e) => e.number);
  return { ...r, list };
}

describe("conflict-autofix", () => {
  it("AC-1: --list prints only PR 1, says why 3, 4 and 5 are skipped, and changes no ref or file; --only 3 takes the draft", () => {
    const { dir, git } = makeRepo([1, 2, 3, 4, 5]);
    const before = [git("status", "--porcelain"), git("for-each-ref")];
    const r = run(dir, FIVE);
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual([{ number: 1, branch: "claude/pr-1", files: [INDEX] }]);
    expect(r.stderr).toMatch(/\b3\b.*draft/);
    expect(r.stderr).toMatch(/\b4\b.*conflict-autofix-failed/);
    expect(r.stderr).toMatch(/\b5\b.*fork/);
    expect([git("status", "--porcelain"), git("for-each-ref")]).toEqual(before);
    for (const [only, want] of Object.entries({ 2: [], 3: [3], 4: [], 5: [] })) {
      const one = run(dir, FIVE, "--only", only);
      expect(one.status, `--only ${only}: ${one.stderr}`).toBe(0);
      expect(one.list(), `--only ${only}`).toEqual(want);
    }
  });

  it("AC-1: a PR labelled no-conflict-autofix is skipped, with --only too", () => {
    const { dir } = makeRepo([1, 3]);
    const prs = [pr(1, { label: "no-conflict-autofix" }), pr(3)];
    const all = run(dir, prs);
    expect(all.status, all.stderr).toBe(0);
    expect(all.list()).toEqual([3]);
    const only = run(dir, prs, "--only", "1");
    expect(only.status, only.stderr).toBe(0);
    expect(only.list()).toEqual([]);
    for (const r of [all, only]) expect(r.stderr).toMatch(/\b1\b.*labelled no-conflict-autofix/);
  });

  it("AC-2: 7 conflicting PRs give the 5 oldest, and stderr counts the 2 left", () => {
    const all = [14, 13, 12, 11, 10, 9, 8];
    const r = run(
      makeRepo(all).dir,
      all.map((n) => pr(n)),
    );
    expect(r.status, r.stderr).toBe(0);
    expect(r.list()).toEqual([8, 9, 10, 11, 12]);
    expect(r.stderr).toContain("conflict-autofix: 2 more conflicting PRs left for the next run");
  });

  it("AC-2: bad JSON, or a missing ref, prints one stderr line and exits 2; an unsafe branch name is skipped", () => {
    const { dir } = makeRepo([1, 3]);
    for (const input of ["not json", [pr(1), pr(99)]]) {
      const r = run(dir, input);
      expect(r.status, r.stderr).toBe(2);
      expect(r.stdout).toBe("");
      expect(r.stderr).toMatch(/^conflict-autofix: [^\n]+\n$/);
    }
    // `refs/heads/main` as a branch name: pushing to it would push to main.
    for (const ref of ["claude/x$(id)", "refs/heads/main"]) {
      const r = run(dir, [pr(1, { ref }), pr(3)]);
      expect(r.status, r.stderr).toBe(0);
      expect(r.list(), ref).toEqual([3]);
      expect(r.stderr, ref).toMatch(/\b1\b.*branch/);
    }
  });
});
