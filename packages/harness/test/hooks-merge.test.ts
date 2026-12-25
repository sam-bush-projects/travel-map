import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import {
  caseTitle,
  decision,
  loadFixtures,
  loadMergeGuard,
  preToolUse,
  runHook,
} from "./hooks-helpers.js";

const fixtures = loadFixtures("merge");
const KINDS = ["merge", "auto-merge", "approve", "push-to-main", "force-push", "queue"];
/** Branch for cases that do not set one: not main. */
const DEFAULT_BRANCH = "claude/x";

const commands = (cases: typeof fixtures.deny) =>
  cases.filter((c) => c.tool_name === "Bash").map((c) => String(c.tool_input.command));

/** Every deny command the spec lists under AC-8. */
const SPEC_DENY = [
  "gh pr merge 3",
  "gh pr merge 3 --auto --squash",
  "gh pr review 3 --approve",
  "gh api -X PUT repos/o/r/pulls/3/merge",
  "gh api -X PUT repos/o/r/pulls/3/ccr/auto_merge",
  "git push origin main",
  "git push origin HEAD:main",
  "git push --force",
  "git push -f origin x",
  "git push --force-with-lease",
  "git push origin +x",
  "cd x && gh pr merge 3",
];

/** Every allow command the spec lists under AC-9, except the heredoc (checked separately). */
const SPEC_ALLOW = [
  "git push -u origin claude/x",
  "gh api repos/o/r/pulls -f title=t -f head=h -f base=main",
  "gh pr view 3",
  "gh label list",
  'echo "never gh pr merge"',
];

describe("hooks", () => {
  const tmpDirs: string[] = [];
  afterEach(() => {
    for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** A temp git repo with one commit, checked out on `branch`. */
  function repoOnBranch(branch: string): string {
    const dir = mkdtempSync(join(tmpdir(), "hooks-merge-"));
    tmpDirs.push(dir);
    const git = (args: string[]) => {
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
    };
    git(["init", "-q", "-b", branch]);
    git(["commit", "-q", "--allow-empty", "--no-verify", "-m", "baseline"]);
    return dir;
  }

  it("AC-8: merge.json has every deny case the spec lists, each with a kind, and every kind has its own message", async () => {
    expect(commands(fixtures.deny)).toEqual(expect.arrayContaining(SPEC_DENY));
    expect(
      fixtures.deny.some(
        (c) =>
          c.kind === "auto-merge" &&
          String(c.tool_input.command).startsWith("gh api graphql") &&
          String(c.tool_input.command).includes("enablePullRequestAutoMerge"),
      ),
    ).toBe(true);
    for (const c of fixtures.deny) expect(KINDS, caseTitle(c)).toContain(c.kind);

    const { MESSAGES } = await loadMergeGuard();
    expect(Object.keys(MESSAGES).sort()).toEqual([...KINDS].sort());
    const messages = Object.values(MESSAGES);
    expect(new Set(messages).size, "every kind has a different message").toBe(KINDS.length);
    for (const m of messages) expect(m).toBeTypeOf("string");
  });

  it.each(fixtures.deny.map((c) => [caseTitle(c), c] as const))(
    "AC-8: denies %s with its kind's own message",
    async (_title, c) => {
      const { decide, MESSAGES } = await loadMergeGuard();
      const result = decide(preToolUse(c), {
        currentBranch: c.currentBranch ?? DEFAULT_BRANCH,
      });
      expect(result.allow).toBe(false);
      expect(result.kind).toBe(c.kind);
      expect(result.reason).toBe(MESSAGES[c.kind as keyof typeof MESSAGES]);
    },
  );

  it("AC-8: git push with no refspec in a repo on main is denied through run.sh", async () => {
    const { MESSAGES } = await loadMergeGuard();
    const cwd = repoOnBranch("main");
    const result = decision(
      runHook(
        "merge-guard",
        preToolUse({ tool_name: "Bash", tool_input: { command: "git push" } }, cwd),
        {
          cwd,
        },
      ),
    );
    expect(result.denied, result.output).toBe(true);
    expect(result.reason).toContain(MESSAGES["push-to-main"]);
  });

  it("AC-9: merge.json has every allow case the spec lists, including a heredoc commit that mentions gh pr merge", () => {
    expect(commands(fixtures.allow)).toEqual(expect.arrayContaining(SPEC_ALLOW));
    expect(
      fixtures.allow.some((c) => {
        const command = String(c.tool_input.command);
        return (
          command.startsWith("git commit -F - <<") &&
          command.split("\n").slice(1).join("\n").includes("gh pr merge")
        );
      }),
    ).toBe(true);
  });

  it.each(fixtures.allow.map((c) => [caseTitle(c), c] as const))(
    "AC-9: allows %s",
    async (_title, c) => {
      const { decide } = await loadMergeGuard();
      const result = decide(preToolUse(c), { currentBranch: c.currentBranch ?? DEFAULT_BRANCH });
      expect(result).toMatchObject({ allow: true });
    },
  );

  it("AC-9: git push with no refspec on a non-main branch is allowed through run.sh", () => {
    const cwd = repoOnBranch("claude/x");
    const result = runHook(
      "merge-guard",
      preToolUse({ tool_name: "Bash", tool_input: { command: "git push" } }, cwd),
      { cwd },
    );
    expect(result.status, decision(result).output).toBe(0);
  });

  it("AC-7: merge-guard denies malformed (non-JSON) input, via run.sh with stdin `not json`", () => {
    const result = decision(runHook("merge-guard", "not json"));
    expect(result.denied, result.output).toBe(true);
    expect(result.reason).not.toBe("");
  });
});

describe("agent-queue", () => {
  const find = (cases: typeof fixtures.deny, command: (value: string) => boolean) =>
    cases.find((c) => c.tool_name === "Bash" && command(String(c.tool_input.command)));

  it("AC-6: denies gh api graphql with enqueuePullRequest, with kind queue and a message naming pnpm pr:queue", async () => {
    const row = find(
      fixtures.deny,
      (command) => command.startsWith("gh api graphql") && command.includes("enqueuePullRequest"),
    );
    expect(row, "merge.json deny row with enqueuePullRequest").toMatchObject({ kind: "queue" });

    const { decide } = await loadMergeGuard();
    const result = decide(preToolUse(row!), { currentBranch: DEFAULT_BRANCH });
    expect(result).toMatchObject({ allow: false, kind: "queue" });
    expect(result.reason).toContain("pnpm pr:queue");

    const hook = decision(runHook("merge-guard", preToolUse(row!)));
    expect(hook.denied, hook.output).toBe(true);
    expect(hook.reason).toContain("pnpm pr:queue");
  });

  it("AC-6: the queue, merge and auto-merge messages name pnpm pr:queue and drop `never the agent`; the others keep it", async () => {
    const messages: Record<string, string> = (await loadMergeGuard()).MESSAGES;
    for (const kind of ["merge", "auto-merge", "queue"]) {
      expect(messages[kind], kind).toContain("pnpm pr:queue");
      expect(messages[kind], kind).not.toContain("never the agent");
    }
    for (const kind of ["approve", "push-to-main", "force-push"]) {
      expect(messages[kind], kind).toContain("never the agent");
      expect(messages[kind], kind).not.toContain("pnpm pr:queue");
    }
  });

  it("AC-6: allows pnpm pr:queue 7", async () => {
    const row = find(fixtures.allow, (command) => command === "pnpm pr:queue 7");
    expect(row, "merge.json allow row `pnpm pr:queue 7`").toBeDefined();

    const { decide } = await loadMergeGuard();
    const result = decide(preToolUse(row!), { currentBranch: DEFAULT_BRANCH });
    expect(result).toMatchObject({ allow: true });
  });
});
