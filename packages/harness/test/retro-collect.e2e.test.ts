import { spawnSync } from "node:child_process";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../src/repo.js";

describe("learning-loop", () => {
  it("AC-6: `pnpm retro:collect --since bad` passes on a non-zero exit code", () => {
    const result = spawnSync("pnpm", ["retro:collect", "--since", "bad"], {
      cwd: repoRoot,
      env: cleanEnv(),
      encoding: "utf8",
    });
    const detail = `status: ${result.status}\nstdout: ${JSON.stringify(result.stdout)}\nstderr: ${JSON.stringify(result.stderr)}`;
    expect(result.error, `pnpm ran\n${detail}`).toBeUndefined();
    expect(result.status, detail).not.toBe(0);
    expect(result.status, detail).not.toBeNull();
    // The collector's own message, not pnpm's "Missing script" error.
    expect(`${result.stdout}\n${result.stderr}`, detail).toMatch(/^retro-collect:/m);
  });
});
