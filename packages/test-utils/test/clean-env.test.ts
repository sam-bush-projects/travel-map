import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanEnv } from "../src/index.js";

const GIT_CONFIG = [
  "-c",
  "user.name=test",
  "-c",
  "user.email=test@example.invalid",
  "-c",
  "commit.gpgsign=false",
];

describe("test-pyramid", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function tempRepo(): string {
    const dir = mkdtempSync(join(tmpdir(), "clean-env-"));
    dirs.push(dir);
    const init = spawnSync("git", ["init", "-q", dir], { env: cleanEnv() });
    expect(init.status).toBe(0);
    return dir;
  }

  function commitCount(dir: string): number {
    const log = spawnSync("git", ["rev-list", "--all", "--count"], {
      cwd: dir,
      env: cleanEnv(),
      encoding: "utf8",
    });
    return Number(log.stdout.trim() || "0");
  }

  it("AC-6: cleanEnv drops git and CI event variables and keeps PATH", () => {
    const env = cleanEnv({
      GIT_DIR: "/elsewhere/.git",
      GIT_INDEX_FILE: "/elsewhere/.git/index",
      GITHUB_EVENT_NAME: "pull_request",
      GITHUB_EVENT_PATH: "/tmp/event.json",
      GITHUB_OUTPUT: "/tmp/output",
      PATH: "/usr/bin:/bin",
    });
    expect(env).toEqual({ PATH: "/usr/bin:/bin" });
  });

  it("AC-7: with GIT_DIR inherited, git under cleanEnv commits to its own repo only", () => {
    const outer = tempRepo();
    const inner = tempRepo();
    writeFileSync(join(inner, "file.txt"), "x\n");
    // Simulate running inside a git hook of `outer`, which exports GIT_DIR.
    const inherited = { ...process.env, GIT_DIR: join(outer, ".git") };

    const run = (args: string[]) =>
      spawnSync("git", [...GIT_CONFIG, ...args], { cwd: inner, env: cleanEnv(inherited) });
    expect(run(["add", "file.txt"]).status).toBe(0);
    expect(run(["commit", "-q", "-m", "inner"]).status).toBe(0);

    expect(commitCount(inner)).toBe(1);
    expect(commitCount(outer)).toBe(0);
  });
});
