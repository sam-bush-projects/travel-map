import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { repoRoot } from "../src/repo.js";
import {
  decision,
  makeGitRepo,
  preToolUse,
  runHook,
  stdoutJson,
  type HookName,
} from "./hooks-helpers.js";

const readOf = (file_path: string) => preToolUse({ tool_name: "Read", tool_input: { file_path } });

/** Variables a version manager or an unlock could use to find node or skip the hooks. */
const NODE_FINDERS = [
  "AI_BOOTSTRAP_HOOKS",
  "AI_BOOTSTRAP_REVIEW_GATE",
  "HARNESS_NODE",
  "HARNESS_NODE_DIRS",
  "NVM_DIR",
  "NVM_BIN",
  "FNM_DIR",
  "FNM_MULTISHELL_PATH",
  "VOLTA_HOME",
  "ASDF_DIR",
  "ASDF_DATA_DIR",
  "N_PREFIX",
];

/** cleanEnv() without anything that points at a node install. */
function envWithoutNodeHints(): NodeJS.ProcessEnv {
  const env = cleanEnv();
  for (const key of NODE_FINDERS) delete env[key];
  return env;
}

describe("hooks", () => {
  const tmpDirs: string[] = [];
  afterEach(() => {
    for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  const emptyDir = () => {
    const dir = mkdtempSync(join(tmpdir(), "hooks-empty-"));
    tmpDirs.push(dir);
    return dir;
  };

  it("AC-2: in a bare env (PATH=/usr/bin:/bin) the launcher finds node: Read .env is denied, Read README.md is allowed", () => {
    // Like `env -i PATH=/usr/bin:/bin`: no HOME, no profile, no version manager.
    const env = { PATH: "/usr/bin:/bin" };

    const denied = decision(runHook("secrets-guard", readOf(".env"), { env }));
    expect(denied.denied, denied.output).toBe(true);
    expect(denied.reason).toMatch(/secret/i);
    // Denied by the guard itself, not by the launcher's no-node fallback.
    expect(denied.reason).not.toContain("AI_BOOTSTRAP_HOOKS=off");

    const allowed = runHook("secrets-guard", readOf("README.md"), { env });
    expect(allowed.status, decision(allowed).output).toBe(0);
  });

  it("AC-3: with no node reachable, the guards deny naming AI_BOOTSTRAP_HOOKS=off, and after-edit, stop-check, review-record and usage-watch exit 0 with a warning", () => {
    // The test only proves "no node" if a bare PATH has none.
    for (const node of ["/usr/bin/node", "/bin/node"]) {
      expect(existsSync(node), `${node} exists, so this test cannot hide node`).toBe(false);
    }
    const env: NodeJS.ProcessEnv = {
      ...envWithoutNodeHints(),
      PATH: "/usr/bin:/bin",
      HOME: emptyDir(),
      HARNESS_NODE: join(emptyDir(), "missing/node"),
      // Test-only seam: replaces the fallback dirs (/opt/node*/bin, /usr/local/bin).
      HARNESS_NODE_DIRS: emptyDir(),
    };

    const inputs: Record<HookName, unknown> = {
      "secrets-guard": readOf(".env"),
      "merge-guard": preToolUse({ tool_name: "Bash", tool_input: { command: "gh pr view 3" } }),
      "after-edit": {
        ...preToolUse({
          tool_name: "Edit",
          tool_input: { file_path: join(repoRoot, "README.md") },
        }),
        hook_event_name: "PostToolUse",
      },
      "stop-check": {
        session_id: "test",
        transcript_path: "/dev/null",
        cwd: repoRoot,
        hook_event_name: "Stop",
        stop_hook_active: false,
      },
      "review-gate": preToolUse({
        tool_name: "Bash",
        tool_input: { command: "git push origin feature" },
      }),
      "review-record": {
        session_id: "test",
        transcript_path: "/dev/null",
        cwd: repoRoot,
        hook_event_name: "SubagentStop",
        agent_type: "reviewer",
        agent_id: "agent-1",
        last_assistant_message: "",
      },
      "usage-watch": {
        session_id: "test",
        transcript_path: "/dev/null",
        cwd: repoRoot,
        hook_event_name: "UserPromptSubmit",
      },
    };

    for (const hook of ["secrets-guard", "merge-guard", "review-gate"] as const) {
      const result = decision(runHook(hook, inputs[hook], { env }));
      expect(result.denied, `${hook}: ${result.output}`).toBe(true);
      expect(result.reason, hook).toContain("AI_BOOTSTRAP_HOOKS=off");
    }
    for (const hook of ["after-edit", "stop-check", "review-record", "usage-watch"] as const) {
      const result = runHook(hook, inputs[hook], { env });
      expect(result.status, `${hook}: ${decision(result).output}`).toBe(0);
      const out = stdoutJson(result);
      expect(out?.systemMessage, hook).toMatch(/^hooks: warning:/);
      expect(out?.decision, hook).toBeUndefined();
    }
  });

  it("AC-4: AI_BOOTSTRAP_HOOKS=off makes secrets-guard allow a Read of .env", () => {
    const env = envWithoutNodeHints();

    // Without the unlock the same input is denied, so the allow below is the unlock's doing.
    const locked = decision(runHook("secrets-guard", readOf(".env"), { env }));
    expect(locked.denied, locked.output).toBe(true);

    const unlocked = runHook("secrets-guard", readOf(".env"), {
      env: { ...env, AI_BOOTSTRAP_HOOKS: "off" },
    });
    expect(unlocked.status, decision(unlocked).output).toBe(0);
    expect(unlocked.stderr.trim()).toBe("");
  });

  it("AC-7: AI_BOOTSTRAP_REVIEW_GATE=off lets run.sh review-gate allow an unreviewed push; unset it denies; merge-guard still denies a push to main", () => {
    // A temp repo with one commit and no review record, never the real checkout.
    const { dir } = makeGitRepo(tmpDirs);
    const push = (command: string) =>
      preToolUse({ tool_name: "Bash", tool_input: { command } }, dir);
    const base = { ...envWithoutNodeHints(), CLAUDE_PROJECT_DIR: dir };
    const off = { ...base, AI_BOOTSTRAP_REVIEW_GATE: "off" };

    const unlocked = runHook("review-gate", push("git push origin feature"), {
      cwd: dir,
      env: off,
    });
    expect(unlocked.status, decision(unlocked).output).toBe(0);
    expect(unlocked.stderr.trim()).toBe("");

    const locked = decision(
      runHook("review-gate", push("git push origin feature"), { cwd: dir, env: base }),
    );
    expect(locked.denied, locked.output).toBe(true);
    expect(locked.reason).toMatch(/^review-gate: denied: no passing in-session review/);

    const main = decision(
      runHook("merge-guard", push("git push origin main"), { cwd: dir, env: off }),
    );
    expect(main.denied, main.output).toBe(true);
    expect(main.reason).not.toBe("");
  });
});
