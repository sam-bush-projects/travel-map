import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { repoRoot } from "../src/repo.js";

const SCRIPT = join(repoRoot, "scripts/pr-conflicts.mjs");

const tmpDirs: string[] = [];
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const five = (line3: string) => `line 1\nline 2\n${line3}\nline 4\nline 5\n`;

/**
 * A temp SHA-256 repo. C0 (docs/specs/README.md, b.md, x.md) -> main C1 (x.md line 1 changed);
 * origin/main = C1. From C1: `head` and `pr/1` change README line 3 differently, `pr/2` changes
 * b.md, `pr/own` = `head`. From C0: `pr/4` changes x.md line 1 differently (conflicts with
 * origin/main).
 */
function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), "pr-conflicts-"));
  tmpDirs.push(dir);
  const git = (...args: string[]): string => {
    const r = spawnSync(
      "git",
      [
        "-c",
        "user.name=harness",
        "-c",
        "user.email=harness@example.invalid",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd: dir, env: cleanEnv(), encoding: "utf8" },
    );
    expect(r.status, `git ${args.join(" ")}: ${r.stderr}`).toBe(0);
    return r.stdout.trim();
  };
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const commit = (path: string, text: string, msg: string) => {
    write(path, text);
    git("add", path);
    git("commit", "-q", "--no-verify", "-m", msg);
  };
  git("init", "-q", "-b", "main", "--object-format=sha256");
  write("docs/specs/README.md", five("line 3"));
  write("b.md", "b\n");
  write("x.md", "x1\nx2\nx3\n");
  git("add", "-A");
  git("commit", "-q", "--no-verify", "-m", "C0");
  git("branch", "pr/4");
  commit("x.md", "main\nx2\nx3\n", "C1");
  git("update-ref", "refs/remotes/origin/main", "main");
  git("checkout", "-q", "-b", "head");
  commit("docs/specs/README.md", five("line 3 from head"), "head");
  git("branch", "pr/own");
  git("checkout", "-q", "-b", "pr/1", "main");
  commit("docs/specs/README.md", five("line 3 from pr1"), "pr1");
  git("checkout", "-q", "-b", "pr/2", "main");
  commit("b.md", "b changed\n", "pr2");
  git("checkout", "-q", "pr/4");
  commit("x.md", "pr4\nx2\nx3\n", "pr4");
  git("checkout", "-q", "head");
  return { dir, git };
}

/**
 * A temp SHA-256 repo for `--all`. C0 (a.md, we|ird.md of 5 lines, x.md) -> main C1 (x.md line 1
 * changed); origin/main = C1. From C1: `pr/1` and `pr/2` change line 3 of a.md and we|ird.md
 * differently, `pr/3` adds c.md. From C0: `pr/4` changes x.md line 1 differently (conflicts with
 * origin/main). `refs/remotes/origin/pr/7` = pr/1, `refs/remotes/origin/pr/12` = pr/4.
 */
function makePairRepo() {
  const dir = mkdtempSync(join(tmpdir(), "pr-conflicts-pair-"));
  tmpDirs.push(dir);
  const git = (...args: string[]): string => {
    const r = spawnSync(
      "git",
      [
        "-c",
        "user.name=harness",
        "-c",
        "user.email=harness@example.invalid",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd: dir, env: cleanEnv(), encoding: "utf8" },
    );
    expect(r.status, `git ${args.join(" ")}: ${r.stderr}`).toBe(0);
    return r.stdout.trim();
  };
  const commit = (files: Record<string, string>, msg: string) => {
    for (const [path, text] of Object.entries(files)) writeFileSync(join(dir, path), text);
    git("add", "-A");
    git("commit", "-q", "--no-verify", "-m", msg);
  };
  git("init", "-q", "-b", "main", "--object-format=sha256");
  commit({ "a.md": five("line 3"), "we|ird.md": five("line 3"), "x.md": "x1\nx2\nx3\n" }, "C0");
  git("branch", "pr/4");
  commit({ "x.md": "main\nx2\nx3\n" }, "C1");
  git("update-ref", "refs/remotes/origin/main", "main");
  for (const n of ["1", "2"]) {
    git("checkout", "-q", "-b", `pr/${n}`, "main");
    const text = five(`line 3 from pr${n}`);
    commit({ "a.md": text, "we|ird.md": text }, `pr${n}`);
  }
  git("checkout", "-q", "-b", "pr/3", "main");
  commit({ "c.md": "c\n" }, "pr3");
  git("checkout", "-q", "pr/4");
  commit({ "x.md": "pr4\nx2\nx3\n" }, "pr4");
  git("update-ref", "refs/remotes/origin/pr/7", "pr/1");
  git("update-ref", "refs/remotes/origin/pr/12", "pr/4");
  git("checkout", "-q", "main");
  return { dir, git };
}

interface AllResult {
  mainConflicts: string[];
  comments: Record<string, string>;
}
const MARKER = "<!-- pr-conflicts -->";

const run = (dir: string, ...args: string[]) => {
  expect(existsSync(SCRIPT), "scripts/pr-conflicts.mjs exists").toBe(true);
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: dir,
    env: cleanEnv(),
    encoding: "utf8",
  });
};

describe("cross-pr-conflicts", () => {
  it("AC-1: head vs pr/1 conflicts in docs/specs/README.md and pr/2 is clean: `1 of 2`, exit 1, no ref or worktree change", () => {
    const { dir, git } = makeRepo();
    const before = [git("status", "--porcelain"), git("for-each-ref")];
    const r = run(dir, "--head", "head", "pr/1", "pr/2");
    expect(r.stdout).toContain("pr-conflicts: HEAD conflicts with pr/1 in docs/specs/README.md");
    expect(r.stdout).toContain("pr-conflicts: 1 of 2 open PRs conflict with HEAD");
    expect(r.status).toBe(1);
    expect([git("status", "--porcelain"), git("for-each-ref")]).toEqual(before);
  });

  it("AC-1: pr/2 only prints `no conflicts with 1 open PRs` and exits 0", () => {
    const { dir } = makeRepo();
    const r = run(dir, "--head", "head", "pr/2");
    expect(r.stdout).toContain("pr-conflicts: no conflicts with 1 open PRs");
    expect(r.status).toBe(0);
  });

  it("AC-2: a ref already in head is skipped and not counted", () => {
    const { dir } = makeRepo();
    const r = run(dir, "--head", "head", "pr/1", "pr/own");
    expect(r.stdout).toContain("pr-conflicts: 1 of 1 open PRs conflict with HEAD");
    expect(r.stdout).not.toContain("pr/own");
    expect(r.status).toBe(1);
  });

  it("AC-2: a ref that conflicts with origin/main is reported as skipped and not counted", () => {
    const { dir } = makeRepo();
    const r = run(dir, "--head", "head", "pr/4", "pr/2");
    expect(r.stdout).toContain("pr/4 conflicts with origin/main (GitHub shows it), skipped");
    expect(r.stdout).toContain("pr-conflicts: no conflicts with 1 open PRs");
    expect(r.status).toBe(0);
  });

  it("AC-2: no refs prints `no open PRs to check` and exits 0", () => {
    const { dir } = makeRepo();
    const r = run(dir, "--head", "head");
    expect(r.stdout).toContain("pr-conflicts: no open PRs to check");
    expect(r.status).toBe(0);
  });

  it("AC-2: an unknown ref prints one `pr-conflicts:` line on stderr, nothing on stdout, and exits 2", () => {
    const { dir } = makeRepo();
    const r = run(dir, "--head", "head", "pr/2", "pr/nope");
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
    const errLines = r.stderr.trim().split("\n");
    expect(errLines).toHaveLength(1);
    expect(errLines[0]).toMatch(/^pr-conflicts: /);
  });

  it("AC-4: --all --json: pr/1 and pr/2 conflict in a.md, pr/3 is clean, pr/4 conflicts with main", () => {
    const { dir } = makePairRepo();
    const r = run(dir, "--all", "--json", "pr/1", "pr/2", "pr/3", "pr/4");
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout) as AllResult;
    expect(out.mainConflicts).toEqual(["pr/4"]);
    expect(Object.keys(out.comments).sort()).toEqual(["pr/1", "pr/2"]);
    expect(out.comments["pr/1"]?.startsWith(`${MARKER}\n`)).toBe(true);
    expect(out.comments["pr/2"]?.startsWith(`${MARKER}\n`)).toBe(true);
    expect(out.comments["pr/1"]).toMatch(/^\| pr\/2 \|.*a\.md/m);
    expect(out.comments["pr/2"]).toMatch(/^\| pr\/1 \|.*a\.md/m);
    expect(out.comments["pr/1"]).toContain("| PR | Files |");
    expect(out.comments["pr/1"]).toContain(
      "Whichever PR merges second needs main merged again (open-pr step 11).",
    );
  });

  it("AC-4: a path containing `|` is escaped in the Files cell", () => {
    const { dir } = makePairRepo();
    const r = run(dir, "--all", "--json", "pr/1", "pr/2");
    const out = JSON.parse(r.stdout) as AllResult;
    expect(out.comments["pr/1"]).toContain("we\\|ird.md");
    expect(out.comments["pr/1"]).not.toMatch(/[^\\]\|ird\.md/);
  });

  it("AC-4: --all --json makes no ref or worktree change", () => {
    const { dir, git } = makePairRepo();
    const before = [git("status", "--porcelain"), git("for-each-ref")];
    const r = run(dir, "--all", "--json", "pr/1", "pr/2", "pr/3", "pr/4");
    expect(r.status).toBe(0);
    expect([git("status", "--porcelain"), git("for-each-ref")]).toEqual(before);
  });

  it("AC-4: an origin/pr/<n> ref is keyed <n> and shown as #<n>", () => {
    const { dir } = makePairRepo();
    const r = run(dir, "--all", "--json", "origin/pr/7", "origin/pr/12", "pr/2");
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout) as AllResult;
    expect(out.mainConflicts).toEqual(["12"]);
    expect(Object.keys(out.comments).sort()).toEqual(["7", "pr/2"]);
    expect(out.comments["pr/2"]).toMatch(/^\| #7 \|.*a\.md/m);
    expect(out.comments["7"]).toMatch(/^\| pr\/2 \|.*a\.md/m);
  });

  it("AC-4: --all without --json, and --all with --head, exit 2 with one pr-conflicts line", () => {
    const { dir } = makePairRepo();
    for (const args of [
      ["--all", "pr/1"],
      ["--all", "--json", "--head", "pr/1", "pr/2"],
    ]) {
      const r = run(dir, ...args);
      expect(r.status, args.join(" ")).toBe(2);
      expect(r.stdout).toBe("");
      expect(r.stderr.trim().split("\n")).toHaveLength(1);
      expect(r.stderr).toMatch(/^pr-conflicts: /);
    }
  });

  it("AC-1: local mode shows refs/remotes/origin/pr/7 as #7", () => {
    const { dir } = makePairRepo();
    const r = run(dir, "--head", "pr/2", "refs/remotes/origin/pr/7");
    expect(r.stdout).toMatch(/pr-conflicts: HEAD conflicts with #7 in .*a\.md/);
    expect(r.stdout).toContain("pr-conflicts: 1 of 1 open PRs conflict with HEAD");
    expect(r.status).toBe(1);
  });
});
