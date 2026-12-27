import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { checkGuardrails } from "../src/guardrails.js";
import { sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";
import { runHook, stdoutJson, type HookResult } from "./hooks-helpers.js";

const FUTURE = Date.UTC(2099, 0, 5, 22, 0) / 1000; // 2099-01-05 22:00 UTC
const hourAhead = () => Math.floor(Date.now() / 1000) + 3600;
const window = (used_percentage: number, resets_at = FUTURE) => ({ used_percentage, resets_at });
const output = (r: HookResult) => `status ${r.status}\nstdout: ${r.stdout}\nstderr: ${r.stderr}`;

describe("usage-handoff", () => {
  const tmpDirs: string[] = [];
  afterEach(() => {
    for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** A temp project; `threshold: null` leaves the Limits row out. */
  function project(threshold: number | null = 85) {
    const dir = mkdtempSync(join(tmpdir(), "usage-"));
    tmpDirs.push(dir);
    mkdirSync(join(dir, ".claude"));
    const row = threshold === null ? "" : `| Usage handoff threshold | ${threshold} | x |\n`;
    writeFileSync(
      join(dir, "AGENTS.md"),
      `## Limits\n\n| Limit | Value | Set in |\n| --- | --- | --- |\n| Other | 1 | x |\n${row}`,
    );
    const file = join(dir, ".claude/usage.json");
    // Always this project, never the real checkout: cleanEnv() keeps an inherited value.
    const env: NodeJS.ProcessEnv = { ...cleanEnv(), CLAUDE_PROJECT_DIR: dir };
    delete env.AI_BOOTSTRAP_HOOKS;
    const run = (hook: "statusline" | "usage-watch", stdin: unknown) =>
      runHook(hook, stdin, { env, cwd: dir });
    return {
      file,
      env,
      run,
      usage: (windows: object) => writeFileSync(file, JSON.stringify({ at: 1, ...windows })),
      watch: (session_id = "a", hook_event_name = "PostToolUse", extra: object = {}) =>
        run("usage-watch", { session_id, cwd: dir, hook_event_name, ...extra }),
    };
  }

  const status = (rate_limits?: object) => ({
    model: { id: "claude-test", display_name: "Test Model" },
    ...(rate_limits && { rate_limits }),
  });

  /** The `usage-watch:` lines a run added to the context. */
  function warnings(r: HookResult): string[] {
    expect(r.status, output(r)).toBe(0);
    const hook = stdoutJson(r)?.hookSpecificOutput as { additionalContext?: string } | undefined;
    expect(hook?.additionalContext, output(r)).toBeTypeOf("string");
    return hook!.additionalContext!.split("\n").filter((l) => l.startsWith("usage-watch:"));
  }
  const silent = (r: HookResult) => {
    expect(r.status, output(r)).toBe(0);
    expect(r.stdout, output(r)).toBe("");
  };

  it("AC-1: statusline saves the windows it is given to .claude/usage.json and prints them", () => {
    const p = project();
    const one = p.run("statusline", status({ five_hour: window(23.5) }));
    expect(one.status, output(one)).toBe(0);
    expect(one.stdout.trim()).toBe("Test Model · 5h 24%");
    const saved = JSON.parse(readFileSync(p.file, "utf8")) as Record<string, unknown>;
    expect(saved.five_hour).toEqual(window(23.5));
    expect(saved.at).toBeTypeOf("number");
    expect(saved).not.toHaveProperty("seven_day");

    const both = p.run("statusline", status({ five_hour: window(23), seven_day: window(41) }));
    expect(both.stdout.trim()).toBe("Test Model · 5h 23% · 7d 41%");
    expect(JSON.parse(readFileSync(p.file, "utf8"))).toMatchObject({ seven_day: window(41) });
  });

  it("AC-1: without a five_hour or seven_day window, statusline prints the model and writes nothing", () => {
    for (const limits of [undefined, { spend_limit: window(99) }]) {
      const p = project();
      const fresh = p.run("statusline", status(limits));
      expect(fresh.status, output(fresh)).toBe(0);
      expect(fresh.stdout.trim()).toBe("Test Model");
      expect(existsSync(p.file)).toBe(false);
      writeFileSync(p.file, "old");
      p.run("statusline", status(limits));
      expect(readFileSync(p.file, "utf8")).toBe("old");
    }
  });

  it("AC-1: statusline exits 0 with empty stdout on bad input, and when no node is found", () => {
    const p = project();
    silent(p.run("statusline", "not json"));

    const missing = join(p.file, "missing");
    const env: NodeJS.ProcessEnv = {
      ...p.env,
      PATH: "/usr/bin:/bin",
      HOME: missing,
      HARNESS_NODE: missing,
      HARNESS_NODE_DIRS: missing,
    };
    for (const key of ["NVM_DIR", "FNM_DIR", "VOLTA_HOME", "ASDF_DIR", "ASDF_DATA_DIR"]) {
      delete env[key];
    }
    silent(runHook("statusline", status({ five_hour: window(50) }), { env }));
  });

  it("AC-2: at 87% usage-watch tells the model to hand off, naming the event it ran on", () => {
    for (const event of ["PostToolUse", "UserPromptSubmit"]) {
      const p = project();
      p.usage({ five_hour: window(87) });
      const result = p.watch("a", event);
      expect(result.status, output(result)).toBe(0);
      expect(stdoutJson(result)?.hookSpecificOutput).toEqual({
        hookEventName: event,
        additionalContext:
          "usage-watch: 5-hour limit at 87% (resets 2099-01-05 22:00 UTC). Finish the current step, " +
          "update the handoff (docs/handoffs/<slug>.md, Now: line), tell the human, and end the " +
          "session. Commit and push only as AGENTS.md Boundaries allow.",
      });
    }
  });

  it("AC-2: it warns once per session per window, keeping parallel sessions apart", () => {
    const p = project();
    const reset = hourAhead();
    p.usage({ five_hour: window(87, reset) });
    expect(warnings(p.watch("a"))).toHaveLength(1);
    silent(p.watch("a"));
    silent(p.watch("a", "UserPromptSubmit"));
    expect(warnings(p.watch("b"))).toHaveLength(1);
    silent(p.watch("a"));
    p.usage({ five_hour: window(87, reset + 18_000) });
    expect(warnings(p.watch("a"))).toHaveLength(1);
  });

  it("AC-2: a subagent's call is silent and does not use up the session's warning", () => {
    const p = project();
    p.usage({ five_hour: window(87) });
    silent(p.watch("a", "PostToolUse", { agent_id: "agent-1", agent_type: "implementer" }));
    expect(warnings(p.watch("a"))).toHaveLength(1);
  });

  it("AC-2: the Limits row sets the threshold (85 without one), and both windows share one reply", () => {
    for (const [threshold, used, count] of [
      [85, 84, 0],
      [85, 85, 1],
      [90, 87, 0],
      [null, 84, 0],
      [null, 85, 1],
    ] as const) {
      const p = project(threshold);
      p.usage({ five_hour: window(used) });
      if (count === 0) silent(p.watch());
      else expect(warnings(p.watch())).toHaveLength(count);
    }
    const p = project();
    p.usage({ five_hour: window(87), seven_day: window(95) });
    expect(warnings(p.watch())).toHaveLength(2);
  });

  it("AC-2: a past window, no file or a corrupt file prints nothing and exits 0", () => {
    const p = project();
    silent(p.watch());
    writeFileSync(p.file, "{ not json");
    silent(p.watch());
    p.usage({ five_hour: window(99, hourAhead() - 7200) });
    silent(p.watch());
  });

  it("AC-3: the status line, the hook, the ignored files and the threshold are configured", () => {
    const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
    const text = read(".claude/settings.json");
    const settings = JSON.parse(text) as {
      statusLine?: { type?: string; command?: string };
      hooks: Record<string, Array<{ matcher?: string; hooks: Array<{ command: string }> }>>;
    };
    const command = (name: string) => `"$CLAUDE_PROJECT_DIR"/.claude/hooks/run.sh ${name}`;
    expect(settings.statusLine).toMatchObject({ type: "command", command: command("statusline") });
    for (const event of ["UserPromptSubmit", "PostToolUse"]) {
      const group = (settings.hooks[event] ?? []).find((g) =>
        g.hooks.some((h) => h.command === command("usage-watch")),
      );
      expect(group, `${event} runs usage-watch`).toBeDefined();
      expect(["", "*"], `${event} matcher`).toContain(group!.matcher ?? "");
    }
    const ignored = read(".gitignore")
      .split("\n")
      .map((l) => l.trim());
    expect(ignored).toContain(".claude/usage.json");
    expect(ignored).toContain(".claude/usage-warned.json");
    const row = tableUnder(read("AGENTS.md"), "Limits").find(
      (r) => r["Limit"] === "Usage handoff threshold",
    );
    expect(row?.["Value"]).toBe("85");
    expect(checkGuardrails(text)).toEqual([]);
  });

  it("AC-4: Sessions keeps the handoff current and hands off at the usage threshold, and the template has a Now: line", () => {
    const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

    // One bullet (spec, Dependencies: AGENTS.md is near its size cap).
    const rules = [
      /handoff/i,
      /\bafter (every|each) (finished )?step\b/i,
      /\bhand off\b/i,
      /\busage threshold\b/i,
    ];
    const bullets = sectionText(read("AGENTS.md"), "Sessions")
      .split("\n")
      .filter((l) => l.startsWith("- "));
    expect
      .soft(
        bullets.filter((b) => rules.every((r) => r.test(b))),
        "one Sessions bullet: update the handoff after every step, hand off at the usage threshold",
      )
      .toHaveLength(1);

    const now = sectionText(read("docs/handoffs/_template.md"), "Next session")
      .split("\n")
      .filter((l) => l.startsWith("Now:"));
    expect(now, "the template's Next session has one Now: line").toHaveLength(1);
    for (const part of [/\bbranch\b/i, /\buncommitted\b/i, /\bcheck\b/i, /\bnext action\b/i]) {
      expect.soft(now[0], "the Now: line").toMatch(part);
    }
  });
});
