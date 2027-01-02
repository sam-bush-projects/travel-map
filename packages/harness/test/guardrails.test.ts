import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

/** The checker under test. Loaded per test, so each test fails on its own. */
const load = () => import("../src/guardrails.js");

/** Reads a repo file. Called inside each test, so a missing file fails only its criterion. */
const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

const fixturesDir = join(import.meta.dirname, "fixtures/guardrails");
const fixture = (path: string) => readFileSync(join(fixturesDir, path), "utf8");

interface BadCase {
  file: string;
  ruleWord: string;
  /** The list entry the case adds or drops. When set, one problem must hold both it and the rule word. */
  entry?: string;
  note: string;
}

const cases = JSON.parse(fixture("cases.json")) as BadCase[];
const badFiles = readdirSync(join(fixturesDir, "bad")).sort();

/** Every case the spec lists under AC-2, by the plan's file names. */
const SPEC_CASES = [
  "sandbox-disabled.json",
  "fail-if-unavailable-missing.json",
  "unsandboxed-allowed.json",
  "domains-extra-star.json",
  "domains-extra-example.json",
  "domains-missing.json",
  "excluded-extra-bash.json",
  "excluded-missing.json",
  "allow-write.json",
  "credential-missing.json",
  "bypass-not-disabled.json",
  "allow-bash-star.json",
  "allow-edit.json",
  "allow-missing.json",
  "allow-extra.json",
  "allow-git-branch-wildcard.json",
  "allow-env-example.json",
  "ask-missing-workflows.json",
  "ask-extra.json",
  "deny-missing-merge.json",
  "deny-extra.json",
  "deny-broad-push.json",
  "malformed.json.txt",
];

/** Cases with nothing to name but the file: exactly one problem, no exception. */
const SINGLE_PROBLEM = ["malformed.json.txt"];

// ---------- AC-6: the Limits table ----------

interface HookEntry {
  command?: string;
  timeout?: number;
}
interface Settings {
  hooks?: Record<string, Array<{ hooks?: HookEntry[] }>>;
}

/** The timeout of the hook whose command ends in `run.sh <name>`. */
function hookTimeout(settingsText: string, name: string): number | undefined {
  const settings = JSON.parse(settingsText) as Settings;
  for (const groups of Object.values(settings.hooks ?? {})) {
    for (const group of groups) {
      for (const hook of group.hooks ?? []) {
        if (hook.command?.endsWith(`run.sh ${name}`)) return hook.timeout;
      }
    }
  }
  return undefined;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const maxTurns = (text: string, n: number) => new RegExp(`^maxTurns: ${n}$`, "m").test(text);

/**
 * One check per Limits row, keyed by the row's exact Limit text. Each gets the
 * text of the row's "Set in" file and the row's value.
 */
const LIMIT_PATTERNS: Record<string, (text: string, n: number) => boolean> = {
  "Review rounds before asking a human": (text, n) =>
    sectionText(text, "Subagents").replace(/\*\*/g, "").includes(`${n} review rounds`),
  "CI fix rounds before asking a human": (text, n) => text.includes(`${n} CI fix rounds`),
  "`planner` maxTurns": maxTurns,
  "`test-writer` maxTurns": maxTurns,
  "`implementer` maxTurns": maxTurns,
  "`refactorer` maxTurns": maxTurns,
  "`reviewer` maxTurns": maxTurns,
  "CI reviewer `--max-turns`": (text, n) => new RegExp(`--max-turns ${n}(?![0-9])`).test(text),
  "Stop-check blocks per stop": (text, n) =>
    new RegExp(`Blocks per stop: ${n}(?![0-9])`).test(text),
  "`after-edit` hook timeout": (text, n) => hookTimeout(text, "after-edit") === n,
  "`stop-check` hook timeout": (text, n) => hookTimeout(text, "stop-check") === n,
  "CI job timeout": (text, n) => {
    const workflow = parse(text) as { jobs?: { check?: Record<string, unknown> } };
    return workflow.jobs?.check?.["timeout-minutes"] === n;
  },
  "Core lines per slice": (text, n) => new RegExp(`Core lines per slice: ${n}(?![0-9])`).test(text),
  "Core lines per slice, hard cap": (text, n) =>
    new RegExp(`Core lines per slice, hard cap: ${n}(?![0-9])`).test(text),
  "Core lines per slice, light route": (text, n) =>
    new RegExp(`Core lines per slice, light route: ${n}(?![0-9])`).test(text),
  "Acceptance criteria per slice": (text, n) =>
    new RegExp(`Acceptance criteria per slice: ${n}(?![0-9])`).test(text),
  "Conflict autofix `--max-turns`": (text, n) => new RegExp(`--max-turns ${n}(?![0-9])`).test(text),
  "Conflict autofix job timeout": (text, n) => {
    const workflow = parse(text) as { jobs?: { fix?: Record<string, unknown> } };
    return workflow.jobs?.fix?.["timeout-minutes"] === n;
  },
  "Conflict autofix PRs per run": (text, n) => new RegExp(`MAX_PRS = ${n}(?![0-9])`).test(text),
  "AGENTS.md size": (text, n) => new RegExp(`AGENTS\\.md size: ${n}(?![0-9])`).test(text),
  "Usage handoff threshold": (text, n) =>
    new RegExp(`Usage handoff threshold: ${n}(?![0-9])`).test(text),
  "Trend source max age": (text, n) => new RegExp(`Trend source max age: ${n}(?![0-9])`).test(text),
};

/** The file a "Set in" cell names: its first backticked path, or AGENTS.md for "this file". */
function setInPath(cell: string): string | undefined {
  const quoted = /`([^`]+)`/.exec(cell);
  if (quoted) return quoted[1];
  if (cell.startsWith("this file")) return "AGENTS.md";
  return undefined;
}

// ---------- AC-8 ----------

const DOMAINS = ["registry.npmjs.org", "github.com", "api.github.com", "*.githubusercontent.com"];
const EXCLUDED = [
  "git push *",
  "git fetch *",
  "git pull *",
  "pnpm install*",
  "docker *",
  "pnpm test:e2e*",
  "gh *",
  "pnpm pr:queue *",
];

describe("guardrails", () => {
  it("AC-1: the repo .claude/settings.json passes checkGuardrails() with no problems", async () => {
    const { checkGuardrails } = await load();
    expect(checkGuardrails(read(".claude/settings.json"))).toEqual([]);
  });

  for (const c of cases) {
    it(`AC-2: bad/${c.file} is rejected naming "${c.ruleWord}"`, async () => {
      const { checkGuardrails } = await load();
      const problems = checkGuardrails(fixture(`bad/${c.file}`));
      const wanted = c.entry === undefined ? [c.ruleWord] : [c.ruleWord, c.entry];
      expect(
        problems.some((p: string) => wanted.every((text) => p.includes(text))),
        `bad/${c.file} (${c.note}): a problem containing ${wanted.map((t) => `"${t}"`).join(" and ")}; got ${JSON.stringify(problems)}`,
      ).toBe(true);
      if (SINGLE_PROBLEM.includes(c.file)) expect(problems).toHaveLength(1);
    });
  }

  it("AC-2: the bad fixtures cover every case the spec lists", () => {
    const files = cases.map((c) => c.file);
    expect(files).toEqual(expect.arrayContaining(SPEC_CASES));
    expect([...files].sort(), "every bad/ file is in cases.json, and no more").toEqual(badFiles);
    for (const file of badFiles.filter((f) => f.endsWith(".json"))) {
      expect(
        () => JSON.parse(fixture(`bad/${file}`)) as unknown,
        `bad/${file} parses`,
      ).not.toThrow();
    }
    expect(() => JSON.parse(fixture("bad/malformed.json.txt")) as unknown).toThrow();
  });

  it("AC-6: every Limits row's value is found in its Set in file by that row's pattern", () => {
    const rows = tableUnder(read("AGENTS.md"), "Limits");
    expect(rows.length, "AGENTS.md has a Limits table").toBeGreaterThan(0);
    const failures: string[] = [];
    for (const row of rows) {
      const limit = row["Limit"] ?? "";
      const value = Number.parseInt(row["Value"] ?? "", 10);
      const path = setInPath(row["Set in"] ?? "");
      const pattern = LIMIT_PATTERNS[limit];
      if (!pattern) {
        failures.push(`${limit}: no pattern for this row`);
        continue;
      }
      if (Number.isNaN(value)) {
        failures.push(`${limit}: value ${JSON.stringify(row["Value"])} has no leading integer`);
        continue;
      }
      if (!path) {
        failures.push(`${limit}: Set in ${JSON.stringify(row["Set in"])} names no file`);
        continue;
      }
      let text: string;
      try {
        text = read(path);
      } catch {
        failures.push(`${limit}: ${path} cannot be read`);
        continue;
      }
      if (!pattern(text, value)) failures.push(`${limit}: ${value} not found in ${path}`);
    }
    expect(failures).toEqual([]);
  });

  it("AC-7: .gitignore, .prettierignore and eslint.config.js ignore .claude/worktrees/ (regression guard; can't fail first)", () => {
    for (const file of [".gitignore", ".prettierignore"]) {
      expect(
        read(file)
          .split("\n")
          .map((l) => l.trim()),
        file,
      ).toContain(".claude/worktrees/");
    }
    const ignores = /ignores:\s*\[([^\]]*)\]/.exec(read("eslint.config.js"));
    expect(ignores, "eslint.config.js has an ignores array").not.toBeNull();
    expect(ignores?.[1]).toMatch(new RegExp(`["']${escape(".claude/worktrees/")}["']`));
  });

  it("AC-8: AGENTS.md Guardrails section, with .claude/rules/guardrails.md, names the sandbox, rules, worktree rule and secret scanning command; Status lists guardrails", () => {
    const agents = read("AGENTS.md");
    const section = sectionText(agents, "Guardrails");
    expect(section.trim(), "Guardrails section exists").not.toBe("");
    expect(section).not.toContain("Planned (Layer 10).");
    const required = [
      "sandbox",
      "failIfUnavailable",
      ...DOMAINS,
      ...EXCLUDED,
      "allow",
      "ask",
      "deny",
      "disableBypassPermissionsMode",
      "worktree",
      "claude --worktree",
      "pnpm install",
      "security_and_analysis",
      "secret_scanning_push_protection",
    ];
    // What every task needs stays in AGENTS.md; the rest may live in the rule file it names.
    const always = [
      "sandbox",
      "worktree",
      "claude --worktree",
      "pnpm install",
      "git switch --no-track",
      "git commit -a",
      ".claude/rules/guardrails.md",
    ];
    const missingHere = always.filter((text) => !section.includes(text));
    expect.soft(missingHere, "texts missing from the Guardrails section").toEqual([]);
    const both = `${section}\n${read(".claude/rules/guardrails.md")}`;
    const missing = required.filter((text) => !both.includes(text));
    expect(missing, "texts missing from the section and its rule file").toEqual([]);

    const exists = sectionText(agents, "Status")
      .split("\n")
      .find((l) => l.startsWith("- **Exists:**"));
    expect(exists, "Status has an **Exists:** line").toBeDefined();
    expect(exists).toContain("guardrails");
  });

  it("AC-13: ai-review.yml runs the reviewer with the sandbox off, denies pnpm/npm/npx/node and installs no sandbox", () => {
    const workflow = parse(read(".github/workflows/ai-review.yml")) as {
      jobs: Record<string, { steps: Array<Record<string, unknown>> }>;
    };
    const steps = workflow.jobs["ai-review"]?.steps ?? [];
    const review = steps.find(
      (s) => typeof s.uses === "string" && s.uses.startsWith("anthropics/claude-code-action"),
    );
    expect(review, "the review step exists").toBeDefined();
    const args = (review?.with as Record<string, unknown> | undefined)?.["claude_args"];
    expect(typeof args, "the review step has claude_args").toBe("string");
    const text = args as string;

    const flags = text.match(/(?:^|\s)--settings(?=[\s=]|$)/g) ?? [];
    expect(flags.length, "claude_args has exactly one --settings").toBe(1);
    const value = /(?:^|\s)--settings\s+'([^']*)'(?=\s|$)/.exec(text);
    expect(value, "--settings is followed by a single-quoted JSON string").not.toBeNull();
    const settings = JSON.parse(value?.[1] ?? "") as unknown;
    expect(
      settings,
      "--settings turns the sandbox off and denies pnpm, npm, npx and node, and nothing else",
    ).toEqual({
      sandbox: { enabled: false },
      permissions: {
        deny: ["Bash(pnpm)", "Bash(pnpm *)", "Bash(npm *)", "Bash(npx *)", "Bash(node *)"],
      },
    });

    const installs = steps
      .filter((s) => /bubblewrap|socat|bwrap/.test(JSON.stringify(s)))
      .map((s) => (typeof s.name === "string" ? s.name : "(unnamed step)"));
    expect(installs, "steps that install or run a sandbox").toEqual([]);
  });
});
