import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
});
