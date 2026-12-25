import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { copyRepo, type RepoCopy } from "../src/sandbox.js";
import { decision, runHook } from "./hooks-helpers.js";

/** PostToolUse input for an Edit of `file` (absolute), as Claude Code sends it. */
function editOf(file: string, cwd: string) {
  return {
    session_id: "test",
    transcript_path: "/dev/null",
    cwd,
    hook_event_name: "PostToolUse",
    tool_name: "Edit",
    tool_input: { file_path: file, old_string: "a", new_string: "b" },
    tool_response: { filePath: file, success: true },
  };
}

describe("hooks", () => {
  let repo: RepoCopy | undefined;
  afterEach(() => {
    repo?.cleanup();
    repo = undefined;
  });

  function writeInRepo(rel: string, content: string): string {
    const full = join(repo!.dir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
    return full;
  }

  it("AC-10: after-edit formats a .ts file and exits 2 with path:line:col TS2322", () => {
    repo = copyRepo();
    const file = writeInRepo("packages/harness/src/tmp-bad.ts", 'export const   x: number = "a"\n');

    const result = runHook("after-edit", editOf(file, repo.dir), { root: repo.dir, cwd: repo.dir });

    expect(result.status, decision(result).output).toBe(2);
    expect(result.stderr).toMatch(/packages\/harness\/src\/tmp-bad\.ts:\d+:\d+ TS2322/);
    const formatted = repo.run("pnpm", ["exec", "prettier", "--check", file]);
    expect(formatted.status, formatted.output).toBe(0);
  });

  it("AC-10: after-edit formats a .md file and exits 0", () => {
    repo = copyRepo();
    const file = writeInRepo("docs/tmp-bad.md", "#   Title\n\n*  one\n*  two\n");
    const before = repo.run("pnpm", ["exec", "prettier", "--check", file]);
    expect(before.status, before.output).not.toBe(0);

    const result = runHook("after-edit", editOf(file, repo.dir), { root: repo.dir, cwd: repo.dir });

    expect(result.status, decision(result).output).toBe(0);
    const formatted = repo.run("pnpm", ["exec", "prettier", "--check", file]);
    expect(formatted.status, formatted.output).toBe(0);
  });
});
