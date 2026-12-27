import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { repoRoot } from "../src/repo.js";

const SCRIPT = join(repoRoot, "scripts/handoffs.mjs");

const tmpDirs: string[] = [];
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A spec file's text with the given frontmatter `status:` value. */
const specText = (status: string) => `---\nstatus: ${status}\n---\n\n# x\n`;

/** A handoff for `docs/specs/<spec>.md` with one Slices row per state, and a Next session body. */
function handoff(spec: string, states: string[], next: string, plan = "The plan."): string {
  const rows = states.map((state, i) => `| ${i + 1} | ${state} | b${i + 1} | |`).join("\n");
  return `---\nspec: docs/specs/${spec}.md\n---\n\n# ${spec}: handoff\n\n## Plan\n\n${plan}\n\n## Slices\n\n| # | State | Branch | PR |\n| - | ----- | ------ | -- |\n${rows}\n\n## Next session\n\n${next}\n`;
}

/** A handoff for a task without a spec. */
const noSpec = (next: string) =>
  `---\nspec: none\n---\n\n# task: handoff\n\n## Next session\n\n${next}\n`;

/**
 * A temp SHA-256 git repo with one commit, `origin/main` on it, and `files`
 * written but not committed: a handoff is often uncommitted.
 */
function makeRepo(files: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "handoffs-cli-"));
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
  git("init", "-q", "-b", "main", "--object-format=sha256");
  write("README.md", "# temp\n");
  git("add", "README.md");
  git("commit", "-q", "--no-verify", "-m", "base");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  for (const [path, text] of Object.entries(files)) write(path, text);
  return { dir, git };
}

/** Runs the script in `cwd`, checks it succeeded, and returns its stdout lines. */
function handoffs(cwd: string): string[] {
  expect(existsSync(SCRIPT), "scripts/handoffs.mjs exists").toBe(true);
  const r = spawnSync(process.execPath, [SCRIPT], { cwd, env: cleanEnv(), encoding: "utf8" });
  expect(r.stderr, "no stderr").toBe("");
  expect(r.status, "exit code").toBe(0);
  return r.stdout.trimEnd().split("\n");
}

const open = (lines: string[]) => lines.filter((l) => l.startsWith("open: "));
const cleanup = (lines: string[]) => lines.filter((l) => l.startsWith("cleanup: "));

const NOTHING_DUE = "handoffs: nothing to clean up";

type Repo = ReturnType<typeof makeRepo>;

const staleLine = (file: string, status: string) =>
  `cleanup: docs/handoffs/${file} (spec ${status})`;
const branchLine = (name: string) => `cleanup: branch ${name} (merged into origin/main)`;
const worktreeLine = (path: string, branch: string) =>
  `cleanup: worktree ${path} (branch ${branch} merged)`;

/** Writes `file` in the checkout and commits it on the current branch. */
function commit({ dir, git }: Repo, file: string, text: string): void {
  writeFileSync(join(dir, file), text);
  git("add", file);
  git("commit", "-q", "--no-verify", "-m", `change ${file}`);
}

/**
 * Branch `name` with two commits, squash-merged into main and origin/main, so its tip is in
 * neither. Leaves main checked out.
 */
function squashMerged(repo: Repo, name: string): void {
  const { git } = repo;
  git("switch", "-q", "-c", name, "main");
  commit(repo, `${name}-one.txt`, "one\n");
  commit(repo, `${name}-two.txt`, "two\n");
  git("switch", "-q", "main");
  git("merge", "-q", "--squash", name);
  git("commit", "-q", "--no-verify", "-m", `squash ${name}`);
  git("update-ref", "refs/remotes/origin/main", "main");
}

/** Branch `name` with a commit that origin/main lacks. Leaves main checked out. */
function unmerged(repo: Repo, name: string): void {
  repo.git("switch", "-q", "-c", name, "main");
  commit(repo, `${name}.txt`, "not merged\n");
  repo.git("switch", "-q", "main");
}

/** Adds a worktree at `path` (relative to the repo) and returns the path as git prints it. */
function addWorktree({ dir, git }: Repo, path: string, ...rest: string[]): string {
  git("worktree", "add", "-q", path, ...rest);
  return join(realpathSync(dir), path);
}

/** Runs the script in `cwd` and checks it failed with one `handoffs:` line and no stdout. */
function expectFailure(cwd: string, reason: RegExp, env: NodeJS.ProcessEnv = cleanEnv()): void {
  const r = spawnSync(process.execPath, [SCRIPT], { cwd, env, encoding: "utf8" });
  expect(r.status, `exit code; stdout: ${r.stdout}`).toBe(1);
  expect(r.stderr.trimEnd().split("\n"), "one stderr line").toEqual([
    expect.stringMatching(/^handoffs: \S/),
  ]);
  expect(r.stderr).toMatch(reason);
  expect(r.stdout, "nothing on stdout").toBe("");
}

describe("usage-handoff", () => {
  it("AC-7: package.json has the handoffs script", () => {
    const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.handoffs).toBe("node scripts/handoffs.mjs");
  });

  it("AC-7: an in-progress slice and a spec: none handoff are each one open line; exit 0; nothing is written", () => {
    const { dir, git } = makeRepo({
      "docs/specs/x.md": specText("approved"),
      "docs/handoffs/a.md": handoff("x", ["merged", "in progress"], "Now: run the AC-3 test"),
      "docs/handoffs/b.md": noSpec("Now: re-run CI"),
    });
    const before = git("status", "--porcelain", "-uall");

    const lines = handoffs(dir);
    expect(open(lines)).toEqual([
      "open: docs/handoffs/a.md · slice 2 in progress · Now: run the AC-3 test",
      "open: docs/handoffs/b.md · no slices · Now: re-run CI",
    ]);
    expect(lines).not.toContain("handoffs: nothing to pick up");
    expect(git("status", "--porcelain", "-uall"), "read-only").toBe(before);
  });

  it("AC-7: with no docs/handoffs directory it prints nothing to pick up", () => {
    const { dir } = makeRepo();
    const lines = handoffs(dir);
    expect(lines).toContain("handoffs: nothing to pick up");
    expect(open(lines)).toEqual([]);
  });

  it("AC-7: _template.md is not a handoff", () => {
    const { dir } = makeRepo({
      "docs/handoffs/_template.md": handoff("x", ["not started"], "Now: <next>"),
    });
    const lines = handoffs(dir);
    expect(lines).toContain("handoffs: nothing to pick up");
    expect(open(lines)).toEqual([]);
  });

  it("AC-7: open lines are sorted by file name and name the first slice not merged", () => {
    const { dir } = makeRepo({
      "docs/specs/x.md": specText("approved"),
      "docs/handoffs/c.md": noSpec("Now: third"),
      "docs/handoffs/a.md": handoff("x", ["merged", "in review", "not started"], "Now: first"),
      "docs/handoffs/b.md": handoff("x", ["not started", "not started"], "Now: second"),
    });
    expect(open(handoffs(dir))).toEqual([
      "open: docs/handoffs/a.md · slice 2 in review · Now: first",
      "open: docs/handoffs/b.md · slice 1 not started · Now: second",
      "open: docs/handoffs/c.md · no slices · Now: third",
    ]);
  });

  it("AC-7: a handoff with every slice merged is still open and says all slices merged", () => {
    const { dir } = makeRepo({
      "docs/specs/x.md": specText("approved"),
      "docs/handoffs/a.md": handoff("x", ["merged", "merged"], "Now: record the live check"),
    });
    expect(open(handoffs(dir))).toEqual([
      "open: docs/handoffs/a.md · all slices merged · Now: record the live check",
    ]);
  });

  it("AC-7: without a filled Now: line in Next session it prints Now: none", () => {
    const start = "Start line: `Build slice 1 of docs/specs/x.md`.";
    const { dir } = makeRepo({
      "docs/specs/x.md": specText("approved"),
      "docs/handoffs/a.md": handoff("x", ["not started"], start),
      "docs/handoffs/b.md": handoff("x", ["not started"], start, "Now: a line under Plan"),
      "docs/handoffs/c.md": handoff("x", ["not started"], `Now:\n\n${start}`),
    });
    expect(open(handoffs(dir))).toEqual(
      ["a", "b", "c"].map((f) => `open: docs/handoffs/${f}.md · slice 1 not started · Now: none`),
    );
  });

  it("AC-7: a shell comment in a code fence does not end Next session", () => {
    const fence = "```sh\n# rerun it\npnpm check\n```";
    const { dir } = makeRepo({
      "docs/handoffs/b.md": noSpec(`${fence}\n\nNow: re-run CI`),
    });
    expect(open(handoffs(dir))).toEqual(["open: docs/handoffs/b.md · no slices · Now: re-run CI"]);
  });

  it("AC-7: a status with a trailing comment or a missing spec file leaves the handoff open", () => {
    const { dir } = makeRepo({
      "docs/specs/x.md": specText("approved # draft | approved | implemented | superseded"),
      "docs/handoffs/a.md": handoff("x", ["in progress"], "Now: one"),
      "docs/handoffs/b.md": handoff("gone", ["in progress"], "Now: two"),
    });
    expect(open(handoffs(dir))).toEqual([
      "open: docs/handoffs/a.md · slice 1 in progress · Now: one",
      "open: docs/handoffs/b.md · slice 1 in progress · Now: two",
    ]);
  });

  it("AC-7: a handoff of an implemented or superseded spec is not listed as open", () => {
    const { dir } = makeRepo({
      "docs/specs/done.md": specText("implemented # draft | approved | implemented | superseded"),
      "docs/specs/old.md": specText("superseded"),
      "docs/handoffs/done.md": handoff("done", ["merged"], "Now: nothing"),
      "docs/handoffs/old.md": handoff("old", ["in progress"], "Now: nothing"),
    });
    const lines = handoffs(dir);
    expect(open(lines)).toEqual([]);
    expect(lines).toContain("handoffs: nothing to pick up");
  });

  it("AC-7: run from a subfolder it lists the repo root's handoffs", () => {
    const { dir } = makeRepo({
      "docs/handoffs/b.md": noSpec("Now: re-run CI"),
      "packages/web/README.md": "# web\n",
    });
    expect(open(handoffs(join(dir, "packages/web")))).toEqual([
      "open: docs/handoffs/b.md · no slices · Now: re-run CI",
    ]);
  });

  it("AC-8: a finished handoff, a squash-merged branch and its worktree are the three cleanup lines", () => {
    const repo = makeRepo({
      "docs/specs/done.md": specText("implemented"),
      "docs/specs/x.md": specText("approved"),
      "docs/handoffs/done.md": handoff("done", ["merged"], "Now: nothing"),
      "docs/handoffs/x.md": handoff("x", ["in progress"], "Now: go on"),
    });
    const { dir, git } = repo;
    squashMerged(repo, "squashed");
    // main moves on after the squash, so the branch's tree differs from origin/main's.
    commit(repo, "later.txt", "later\n");
    git("update-ref", "refs/remotes/origin/main", "main");
    unmerged(repo, "wip");
    git("switch", "-q", "-c", "current");
    const path = addWorktree(repo, ".claude/worktrees/squashed", "squashed");
    const before = git("for-each-ref") + git("worktree", "list", "--porcelain");

    // The whole output: no line for the unmerged branch, the current branch or main.
    expect(handoffs(dir)).toEqual([
      "open: docs/handoffs/x.md · slice 1 in progress · Now: go on",
      staleLine("done.md", "implemented"),
      branchLine("squashed"),
      worktreeLine(path, "squashed"),
    ]);
    expect(git("for-each-ref") + git("worktree", "list", "--porcelain"), "read-only").toBe(before);
    expect(existsSync(join(dir, "docs/handoffs/done.md")), "handoff is not deleted").toBe(true);
  });

  it("AC-8: cleanup lines list handoffs, then branches, then worktrees, also a superseded spec", () => {
    const repo = makeRepo({
      "docs/specs/done.md": specText("implemented # draft | approved | implemented | superseded"),
      "docs/specs/old.md": specText("superseded"),
      "docs/handoffs/b-done.md": handoff("done", ["merged"], "Now: nothing"),
      "docs/handoffs/a-old.md": handoff("old", ["in progress"], "Now: nothing"),
    });
    squashMerged(repo, "one");
    squashMerged(repo, "two");
    const two = addWorktree(repo, ".claude/worktrees/two", "two");
    const one = addWorktree(repo, ".claude/worktrees/one", "one");

    const lines = handoffs(repo.dir);
    expect(lines).toContain("handoffs: nothing to pick up");
    expect(lines).not.toContain(NOTHING_DUE);
    const due = cleanup(lines);
    expect(due.slice(0, 4)).toEqual([
      staleLine("a-old.md", "superseded"),
      staleLine("b-done.md", "implemented"),
      branchLine("one"),
      branchLine("two"),
    ]);
    expect(due.slice(4).sort()).toEqual([worktreeLine(one, "one"), worktreeLine(two, "two")]);
  });

  it("AC-8: with only main, the current branch and an unmerged branch, nothing to clean up", () => {
    const repo = makeRepo({
      "docs/specs/x.md": specText("approved"),
      "docs/handoffs/x.md": handoff("x", ["in progress"], "Now: go on"),
    });
    unmerged(repo, "wip");
    // main and `current` would both change nothing, and neither is listed.
    repo.git("switch", "-q", "-c", "current");
    addWorktree(repo, ".claude/worktrees/wip", "wip");

    expect(handoffs(repo.dir)).toEqual([
      "open: docs/handoffs/x.md · slice 1 in progress · Now: go on",
      NOTHING_DUE,
    ]);
  });

  it("AC-8: with no handoffs and no branches it prints both nothing lines", () => {
    const { dir } = makeRepo();
    expect(handoffs(dir)).toEqual(["handoffs: nothing to pick up", NOTHING_DUE]);
  });

  it("AC-8: from a linked worktree it lists the main checkout's merged worktrees, not its own branch", () => {
    const repo = makeRepo();
    squashMerged(repo, "finished");
    squashMerged(repo, "elsewhere");
    const finished = addWorktree(repo, ".claude/worktrees/finished", "finished");
    addWorktree(repo, "outside", "elsewhere");
    addWorktree(repo, ".claude/worktrees/detached", "--detach", "main");
    const here = addWorktree(repo, ".claude/worktrees/here", "-b", "here", "main");

    // `elsewhere` is outside .claude/worktrees/: its branch is due, its worktree is not.
    expect(cleanup(handoffs(here))).toEqual([
      branchLine("elsewhere"),
      branchLine("finished"),
      worktreeLine(finished, "finished"),
    ]);
  });

  it("AC-8: an orphan branch is not listed and does not stop the command", () => {
    const repo = makeRepo();
    squashMerged(repo, "finished");
    repo.git("switch", "-q", "--orphan", "gh-pages");
    commit(repo, "index.html", "<p>site</p>\n");
    repo.git("switch", "-q", "main");

    expect(cleanup(handoffs(repo.dir))).toEqual([branchLine("finished")]);
  });

  it("AC-8: a branch that conflicts with origin/main is not listed and does not stop the command", () => {
    const repo = makeRepo();
    squashMerged(repo, "finished");
    repo.git("switch", "-q", "-c", "clash");
    commit(repo, "README.md", "# from the branch\n");
    repo.git("switch", "-q", "main");
    commit(repo, "README.md", "# from main\n");
    repo.git("update-ref", "refs/remotes/origin/main", "main");

    expect(cleanup(handoffs(repo.dir))).toEqual([branchLine("finished")]);
  });

  it("AC-8: a tag with the branch's name does not change the branch name it prints", () => {
    const repo = makeRepo();
    squashMerged(repo, "finished");
    const path = addWorktree(repo, ".claude/worktrees/finished", "finished");
    repo.git("tag", "finished", "main");

    expect(cleanup(handoffs(repo.dir))).toEqual([
      branchLine("finished"),
      worktreeLine(path, "finished"),
    ]);
  });

  it("AC-8: without origin/main it prints one handoffs: line, nothing else, and exits 1", () => {
    const { dir, git } = makeRepo({
      "docs/specs/done.md": specText("implemented"),
      "docs/handoffs/done.md": handoff("done", ["merged"], "Now: nothing"),
      "docs/handoffs/b.md": noSpec("Now: re-run CI"),
    });
    git("update-ref", "-d", "refs/remotes/origin/main");
    expect(existsSync(SCRIPT), "scripts/handoffs.mjs exists").toBe(true);
    expectFailure(dir, /origin\/main not found; run git fetch origin main/);
  });

  // Guard: the script already does this.
  it("AC-8: outside a git repo it prints one handoffs: line and exits 1", () => {
    const dir = mkdtempSync(join(tmpdir(), "handoffs-no-git-"));
    tmpDirs.push(dir);
    expect(existsSync(SCRIPT), "scripts/handoffs.mjs exists").toBe(true);
    expectFailure(dir, /not a git repository/, {
      ...cleanEnv(),
      GIT_CEILING_DIRECTORIES: dirname(realpathSync(dir)),
    });
  });
});
