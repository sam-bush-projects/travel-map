import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { copyRepo, type RepoCopy } from "../src/sandbox.js";
import { decision, runHook, stdoutJson } from "./hooks-helpers.js";

/** Stop input, as Claude Code sends it. */
function stopInput(cwd: string, stopHookActive: boolean) {
  return {
    session_id: "test",
    transcript_path: "/dev/null",
    cwd,
    hook_event_name: "Stop",
    stop_hook_active: stopHookActive,
  };
}

/** Formatted and lint-clean, but fails typecheck. */
const TYPE_ERROR = 'export const x: number = "a";\n';
/** Formatted, so the check passes with it. */
const NOTE = "# Note\n\nA new file that makes the tree dirty.\n";

describe("hooks", () => {
  let repo: RepoCopy | undefined;
  afterEach(() => {
    repo?.cleanup();
    repo = undefined;
  });

  /** A copy of the repo with a clean git baseline. */
  function cleanRepo(): RepoCopy {
    const copy = copyRepo();
    for (const args of [
      ["init", "-q"],
      ["add", "-A"],
      ["commit", "-q", "--no-verify", "-m", "baseline"],
    ]) {
      const r = copy.git(args);
      expect(r.status, `git ${args.join(" ")}: ${r.output}`).toBe(0);
    }
    expect(copy.git(["status", "--porcelain"]).output.trim()).toBe("");
    return copy;
  }

  const stop = (copy: RepoCopy, active: boolean) =>
    runHook("stop-check", stopInput(copy.dir, active), {
      root: copy.dir,
      cwd: copy.dir,
      timeout: 170_000,
    });

  it("AC-11: (a) on a clean tree stop-check allows without running the check", () => {
    repo = cleanRepo();
    const result = stop(repo, false);
    expect(result.status, decision(result).output).toBe(0);
    expect(`${result.stdout}${result.stderr}`).not.toContain("check:");
    expect(stdoutJson(result)?.decision).toBeUndefined();
  });

  it("AC-11: (b) on a dirty tree with a failing check stop-check blocks with `check: FAILED at`", () => {
    repo = cleanRepo();
    writeFileSync(join(repo.dir, "packages/harness/src/tmp-bad.ts"), TYPE_ERROR);
    const result = stop(repo, false);
    expect(result.status, decision(result).output).toBe(0);
    const out = stdoutJson(result);
    expect(out?.decision, decision(result).output).toBe("block");
    expect(out?.reason).toContain("check: FAILED at");
  });

  it("AC-11: (c) with stop_hook_active: true stop-check allows with a warning", () => {
    repo = cleanRepo();
    writeFileSync(join(repo.dir, "packages/harness/src/tmp-bad.ts"), TYPE_ERROR);
    const result = stop(repo, true);
    expect(result.status, decision(result).output).toBe(0);
    const out = stdoutJson(result);
    expect(out?.decision, decision(result).output).toBeUndefined();
    expect(out?.systemMessage).toMatch(/^hooks: warning:/);
  });

  it("AC-11: (d) on a dirty tree with a passing check stop-check allows", () => {
    repo = cleanRepo();
    writeFileSync(join(repo.dir, "docs/tmp-note.md"), NOTE);
    const result = stop(repo, false);
    expect(result.status, decision(result).output).toBe(0);
    expect(stdoutJson(result)?.decision, decision(result).output).toBeUndefined();
  });

  it("with no pnpm on the PATH stop-check allows with a warning that names pnpm", () => {
    repo = cleanRepo();
    writeFileSync(join(repo.dir, "docs/tmp-note.md"), NOTE);
    // Only git and node: a real node folder may hold pnpm too.
    const bin = join(repo.dir, "node_modules/tmp-bin");
    mkdirSync(bin);
    symlinkSync(process.execPath, join(bin, "node"));
    const result = runHook("stop-check", stopInput(repo.dir, false), {
      root: repo.dir,
      cwd: repo.dir,
      env: { ...cleanEnv(), PATH: `${bin}:/usr/bin:/bin`, HARNESS_NODE: join(bin, "node") },
    });
    expect(result.status, decision(result).output).toBe(0);
    const out = stdoutJson(result);
    expect(out?.decision, decision(result).output).toBeUndefined();
    expect(out?.systemMessage).toContain("could not run pnpm check: spawnSync pnpm ENOENT");
  });
});
