import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { repoRoot } from "../src/repo.js";

const SCRIPT = join(repoRoot, "scripts/refactor-check.mjs");
const UNKNOWN_HASH = "0123456789abcdef".repeat(4);

const tmpDirs: string[] = [];
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const tmp = () => {
  const dir = mkdtempSync(join(tmpdir(), "refactor-check-"));
  tmpDirs.push(dir);
  return dir;
};

/** Committed files of the base commit. */
const BASE: Record<string, string> = {
  ".gitignore": "ignored/\n",
  "src/a.ts": "a1\na2\na3\n",
  "src/b.ts": "b1\n",
  "src/staged.ts": "s1\n",
  "src/gone.ts": "gone\n",
  "src/my file.ts": "m1\n",
  "test/a.test.ts": "test a\n",
  "test/fixtures/data.json": "{}\n",
  "docs/specs/x.md": "# x\n",
  "package.json": "{}\n",
};

/**
 * A temp SHA-256 git repo with a base commit, then uncommitted work of every kind: an
 * unstaged edit, a staged edit, a staged new file, a staged file edited again, a deletion,
 * and untracked files (in a new folder, with spaces in the name, and a test file).
 */
function makeRepo() {
  const dir = tmp();
  const git = (args: string[], env: Record<string, string> = {}): string => {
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
      { cwd: dir, env: { ...cleanEnv(), ...env }, encoding: "utf8" },
    );
    expect(r.status, `git ${args.join(" ")}: ${r.stderr}`).toBe(0);
    return r.stdout;
  };
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const read = (path: string) => readFileSync(join(dir, path), "utf8");
  const has = (path: string) => existsSync(join(dir, path));
  const remove = (path: string) => rmSync(join(dir, path));

  git(["init", "-q", "-b", "main", "--object-format=sha256"]);
  for (const [path, text] of Object.entries(BASE)) write(path, text);
  git(["add", "-A"]);
  git(["commit", "-q", "--no-verify", "-m", "base"]);

  write("src/a.ts", "a1\na2 changed\na3\n");
  write("src/staged.ts", "s1\ns2 staged\n");
  write("src/added.ts", "added and staged\n");
  write("src/b.ts", "b1\nb2 staged\n");
  git(["add", "src/staged.ts", "src/added.ts", "src/b.ts"]);
  write("src/b.ts", "b1\nb2 staged\nb3 unstaged\n");
  remove("src/gone.ts");
  write("src/new dir/deep/un tracked.ts", "u1\nu2\n");
  write("test/new.test.ts", "new test\n");

  /** The hash of the working tree, built here in a throwaway index. */
  const treeNow = () => {
    const env = { GIT_INDEX_FILE: join(tmp(), "index") };
    git(["read-tree", "HEAD"], env);
    git(["add", "-A"], env);
    return git(["write-tree"], env).trim();
  };
  const state = () => ({
    status: git(["status", "--porcelain", "-uall"]),
    staged: git(["diff", "--cached"]),
    index: git(["ls-files", "-s"]),
  });
  return { dir, git, write, read, has, remove, treeNow, state };
}

function run(cwd: string, ...args: string[]) {
  expect(existsSync(SCRIPT), "scripts/refactor-check.mjs exists").toBe(true);
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd,
    env: { ...cleanEnv(), GIT_CEILING_DIRECTORIES: tmpdir() },
    encoding: "utf8",
  });
  return { status: r.status, stdout: r.stdout, output: r.stdout + r.stderr };
}

/** Runs `--start` and returns the hash. */
function start(cwd: string) {
  const r = run(cwd, "--start");
  expect(r.status, r.output).toBe(0);
  return r.stdout.trim();
}

const protectedLines = (paths: string[]) =>
  paths.map((p) => `refactor-check: protected file changed: ${p}`).sort();

const printed = (output: string) => output.split("\n").filter((line) => line !== "");

describe("refactor-step", () => {
  it("AC-4: --start prints the working tree's hash, untracked files included, and leaves git alone", () => {
    const repo = makeRepo();
    const before = repo.state();

    const r = run(repo.dir, "--start");

    expect(r.status, r.output).toBe(0);
    expect(r.stdout).toMatch(/^[0-9a-f]{64}\n$/);
    expect(r.stdout.trim()).toBe(repo.treeNow());
    expect(repo.state()).toEqual(before);
  });

  it("AC-4: after a source edit, <tree> prints the files and lines changed and exits 0", () => {
    const repo = makeRepo();
    const tree = start(repo.dir);
    repo.write("src/a.ts", "a1\nnew 1\nnew 2\nnew 3\n");
    const before = repo.state();

    const r = run(repo.dir, tree);

    expect(r.stdout).toBe("refactor-check: 1 files changed, +3 -2\n");
    expect(r.status).toBe(0);
    expect(repo.state()).toEqual(before);
  });

  it("AC-4: with nothing changed since --start, <tree> reports 0 files", () => {
    const repo = makeRepo();
    const r = run(repo.dir, start(repo.dir));
    expect(r.stdout).toBe("refactor-check: 0 files changed, +0 -0\n");
    expect(r.status).toBe(0);
  });

  it("AC-4: untracked files in new folders and names with spaces are counted", () => {
    const repo = makeRepo();
    const tree = start(repo.dir);
    repo.write("src/my file.ts", "m1\nm2\n");
    repo.write("src/new dir/deep/un tracked.ts", "u1\n");
    repo.write("src/other dir/er/new file.ts", "n1\nn2\n");

    const r = run(repo.dir, tree);

    expect(r.stdout).toBe("refactor-check: 3 files changed, +3 -1\n");
    expect(r.status).toBe(0);
  });

  const PROTECTED = [
    ["a test file", "test/a.test.ts", "src/extra.test.ts"],
    ["a fixture", "test/fixtures/data.json", "packages/p/test/fixtures/new one.json"],
    ["a spec", "docs/specs/x.md", "docs/specs/new.md"],
    ["a package.json", "package.json", "packages/new/package.json"],
  ] as const;

  it.each(PROTECTED)("AC-5: changing %s exits 1 and names it", (_, existing) => {
    const repo = makeRepo();
    const tree = start(repo.dir);
    repo.write(existing, "changed\n");
    repo.write("src/a.ts", "a source edit too\n");

    const r = run(repo.dir, tree);

    expect(printed(r.output)).toEqual(protectedLines([existing]));
    expect(r.status).toBe(1);
  });

  it.each(PROTECTED)("AC-5: adding %s exits 1 and names it", (_, _existing, added) => {
    const repo = makeRepo();
    const tree = start(repo.dir);
    repo.write(added, "added\n");

    const r = run(repo.dir, tree);

    expect(printed(r.output)).toEqual(protectedLines([added]));
    expect(r.status).toBe(1);
  });

  it.each(PROTECTED)("AC-5: deleting %s exits 1 and names it", (_, existing) => {
    const repo = makeRepo();
    const tree = start(repo.dir);
    repo.remove(existing);

    const r = run(repo.dir, tree);

    expect(printed(r.output)).toEqual(protectedLines([existing]));
    expect(r.status).toBe(1);
  });

  it("AC-5: every protected path gets its own line, specs, lockfiles and the workspace file too", () => {
    const repo = makeRepo();
    const tree = start(repo.dir);
    const paths = [
      "src/a.spec.ts",
      "packages/p/test/helper file.ts",
      "pnpm-workspace.yaml",
      "pnpm-lock.yaml",
      "test/new.test.ts",
    ];
    for (const path of paths) repo.write(path, "changed after start\n");

    const r = run(repo.dir, tree);

    expect(printed(r.output).sort()).toEqual(protectedLines(paths));
    expect(r.status).toBe(1);
  });

  it("AC-5: moving a test file into the source names the test file", () => {
    const repo = makeRepo();
    const tree = start(repo.dir);
    repo.write("src/moved.ts", repo.read("test/a.test.ts"));
    repo.remove("test/a.test.ts");

    const r = run(repo.dir, tree);

    expect(printed(r.output)).toEqual(protectedLines(["test/a.test.ts"]));
    expect(r.status).toBe(1);
  });

  it.each([
    ["an unknown hash", [UNKNOWN_HASH]],
    ["a bad hash", ["not-a-hash"]],
    ["no argument", []],
    ["--undo with an unknown hash", ["--undo", UNKNOWN_HASH]],
    ["--undo with a bad hash", ["--undo", "not-a-hash"]],
    ["--undo without a hash", ["--undo"]],
  ])("AC-5: %s exits 2 with a refactor-check: line and changes nothing", (_, args) => {
    const repo = makeRepo();
    const before = { ...repo.state(), tree: repo.treeNow() };

    const r = run(repo.dir, ...args);

    expect(r.output).toMatch(/^refactor-check: .+/);
    expect(r.status).toBe(2);
    expect({ ...repo.state(), tree: repo.treeNow() }).toEqual(before);
  });

  it.each([
    ["--start", ["--start"]],
    ["<tree>", [UNKNOWN_HASH]],
    ["--undo", ["--undo", UNKNOWN_HASH]],
  ])("AC-5: %s outside a git repo exits 2", (_, args) => {
    const dir = tmp();
    writeFileSync(join(dir, "keep.ts"), "keep\n");

    const r = run(dir, ...args);

    expect(r.output).toMatch(/^refactor-check: .+/);
    expect(r.status).toBe(2);
    expect(readFileSync(join(dir, "keep.ts"), "utf8")).toBe("keep\n");
  });

  it("AC-6: --undo restores changed and deleted files, removes added ones and matches <tree>", () => {
    const repo = makeRepo();
    const tree = start(repo.dir);
    const before = repo.state();

    repo.write("src/a.ts", "refactored\n");
    repo.write("src/staged.ts", "refactored\n");
    repo.write("src/my file.ts", "refactored\n");
    repo.remove("src/b.ts");
    repo.remove("src/new dir/deep/un tracked.ts");
    repo.write("src/helper.ts", "helper\n");
    repo.write("src/brand new/in er/a helper.ts", "helper\n");

    const r = run(repo.dir, "--undo", tree);

    expect(r.stdout).toBe("refactor-check: restored 7 files\n");
    expect(r.status).toBe(0);
    expect(repo.treeNow()).toBe(tree);
    expect(repo.has("src/helper.ts")).toBe(false);
    expect(repo.has("src/brand new/in er/a helper.ts")).toBe(false);
    // Work from before --start is still there, and what was staged is still staged.
    expect(repo.read("src/a.ts")).toBe("a1\na2 changed\na3\n");
    expect(repo.read("src/staged.ts")).toBe("s1\ns2 staged\n");
    expect(repo.read("src/added.ts")).toBe("added and staged\n");
    expect(repo.read("src/b.ts")).toBe("b1\nb2 staged\nb3 unstaged\n");
    expect(repo.read("src/new dir/deep/un tracked.ts")).toBe("u1\nu2\n");
    expect(repo.has("src/gone.ts")).toBe(false);
    expect(repo.state()).toEqual(before);
  });

  it("AC-6: --undo also restores deleted and added protected files, from a subfolder", () => {
    const repo = makeRepo();
    const tree = start(repo.dir);
    const before = repo.state();

    repo.remove("test/a.test.ts");
    repo.remove("test/new.test.ts");
    repo.remove("docs/specs/x.md");
    repo.write("package.json", '{ "dependencies": {} }\n');
    repo.write("test/fixtures/extra.json", "{}\n");

    const r = run(join(repo.dir, "src"), "--undo", tree);

    expect(r.stdout).toBe("refactor-check: restored 5 files\n");
    expect(r.status).toBe(0);
    expect(repo.treeNow()).toBe(tree);
    expect(repo.read("test/new.test.ts")).toBe("new test\n");
    expect(repo.has("test/fixtures/extra.json")).toBe(false);
    expect(repo.state()).toEqual(before);
  });

  it("AC-6: --undo leaves files that git ignores alone", () => {
    const repo = makeRepo();
    repo.write("ignored/kept.txt", "before\n");
    const tree = start(repo.dir);
    repo.write("ignored/later.txt", "after\n");
    repo.write("src/a.ts", "refactored\n");

    const r = run(repo.dir, "--undo", tree);

    expect(r.stdout).toBe("refactor-check: restored 1 files\n");
    expect(r.status).toBe(0);
    expect(repo.read("ignored/kept.txt")).toBe("before\n");
    expect(repo.read("ignored/later.txt")).toBe("after\n");
  });

  it.each([true, false])(
    "AC-6: --undo keeps an ignored file whose rule went (restorable: %s)",
    (ok) => {
      const repo = makeRepo();
      repo.write("ignored/kept.txt", "kept\n");
      const tree = start(repo.dir);
      repo.write(".gitignore", "");
      const blob = repo.git(["rev-parse", `${tree}:.gitignore`]).trim();
      if (!ok) repo.remove(`.git/objects/${blob.slice(0, 2)}/${blob.slice(2)}`);

      const r = run(repo.dir, "--undo", tree);

      expect(r.output).toMatch(ok ? /restored 1 files/ : /could not restore \.gitignore/);
      expect(r.status).toBe(ok ? 0 : 2);
      expect(repo.read("ignored/kept.txt")).toBe("kept\n");
    },
  );
});
