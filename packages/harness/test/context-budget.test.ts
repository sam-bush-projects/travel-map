import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, matchesGlob } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { describe, expect, it } from "vitest";
import { parseFrontmatter, sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

/** The checker under test. Loaded per test, so each test fails on its own. */
const load = async () => {
  const mod = (await import("../src/context-budget.js")) as Record<string, unknown>;
  const check = mod["checkContextBudget"];
  expect(typeof check, "src/context-budget.ts exports checkContextBudget()").toBe("function");
  return check as (root: string) => string[];
};

/** Writes `files` (repo-relative path → text) into a new temp root. */
function fakeRoot(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "context-budget-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

/** An AGENTS.md whose Limits table has the rows in `rows` as `[Limit, Value]`. */
function agentsMd(rows: Array<[string, string]>, extra = ""): string {
  const table = rows.map(([name, value]) => `| ${name} | ${value} | this file |`).join("\n");
  return [
    "# AGENTS.md",
    "",
    "## Product",
    "",
    `A demo — with a multi-byte dash and café.${extra}`,
    "",
    "## Limits",
    "",
    "| Limit | Value | Set in |",
    "| ----- | ----- | ------ |",
    "| Review rounds with blocking findings before asking a human | 2 | this file |",
    table,
    "",
    "## Boundaries",
    "",
    "- None.",
    "",
  ].join("\n");
}

/** A root whose AGENTS.md is well under its cap, plus `files`. */
const rootWith = (files: Record<string, string>) =>
  fakeRoot({ "AGENTS.md": agentsMd([["AGENTS.md size", "100000"]]), ...files });

const RULE = ".claude/rules/demo.md";
/** A temp git repo whose AGENTS.md says `pointer`, with `rule` as its rule file. Tracks all but `untracked.ts`. */
function ruleRepo(rule: string, pointer = `Details: \`${RULE}\`.`): string {
  const root = fakeRoot({
    "AGENTS.md": agentsMd([["AGENTS.md size", "100000"]], ` ${pointer}`),
    [RULE]: rule,
    "src/a.ts": "",
    "src/deep/b.mjs": "",
    "docs/x.md": "",
    "untracked.ts": "",
  });
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, env: cleanEnv(), stdio: "pipe" });
  git("init", "-q");
  git("add", "AGENTS.md", ".claude", "src", "docs");
  return root;
}
/** A rule file with `paths` (YAML, after `paths:`), or no `paths:` key. */
const ruleFile = (paths?: string) =>
  `---\n${paths === undefined ? "description: Demo." : `paths: ${paths}`}\n---\n\n# Demo\n`;

const SKILL = (body: string) =>
  `---\nname: demo\ndescription: A demo skill.\n---\n\n# demo\n\n## Read first\n\n${body}\n`;
const AGENT = (body: string) =>
  `---\nname: demo\ndescription: A demo agent.\ntools: Read\n---\n\n# demo\n\n## Steps\n\n${body}\n`;

/** The 1-based line of `needle` in `text`. */
const lineOf = (text: string, needle: string) =>
  text.split("\n").findIndex((l) => l.includes(needle)) + 1;

describe("context-budget", () => {
  it("AC-1: an AGENTS.md over its Limits row fails with its UTF-8 size; a missing row fails; under the cap and the real repo pass", async () => {
    const checkContextBudget = await load();

    // Over the cap: n is the size in UTF-8 bytes, not characters.
    const over = agentsMd([["AGENTS.md size", "100"]]);
    const n = Buffer.byteLength(over, "utf8");
    expect(n, "fixture has multi-byte characters").toBeGreaterThan(over.length);
    expect(checkContextBudget(fakeRoot({ "AGENTS.md": over }))).toEqual([
      `context-budget: AGENTS.md is ${n} bytes, cap 100 (AGENTS.md Limits)`,
    ]);

    // No row: the missing-row error.
    expect(checkContextBudget(fakeRoot({ "AGENTS.md": agentsMd([]) }))).toEqual([
      'context-budget: AGENTS.md Limits has no "AGENTS.md size" row',
    ]);

    // Under the cap: nothing.
    expect(checkContextBudget(rootWith({}))).toEqual([]);

    // The real repo: nothing.
    expect(checkContextBudget(repoRoot)).toEqual([]);
  });

  it("AC-2: a skill or agent line that reads AGENTS.md as a file fails with its path and line; pointers and package reads pass; the real repo passes", async () => {
    const checkContextBudget = await load();

    // A skill line `Read AGENTS.md`.
    const skillPath = ".claude/skills/demo/SKILL.md";
    const skill = SKILL("- Something else first.\n\n1. Read AGENTS.md first.");
    const skillErrors = checkContextBudget(rootWith({ [skillPath]: skill }));
    expect(skillErrors, "one error for the skill line").toHaveLength(1);
    expect(skillErrors[0]).toContain(skillPath);
    expect(skillErrors[0]).toMatch(
      new RegExp(`:${lineOf(skill, "1. Read AGENTS.md first.")}(?!\\d)`),
    );

    // An agent line ``Read `AGENTS.md` ``.
    const agentPath = ".claude/agents/demo.md";
    const agent = AGENT("1. Read `AGENTS.md`, `docs/testing.md` and the spec.");
    const agentErrors = checkContextBudget(rootWith({ [agentPath]: agent }));
    expect(agentErrors, "one error for the agent line").toHaveLength(1);
    expect(agentErrors[0]).toContain(agentPath);
    expect(agentErrors[0]).toMatch(new RegExp(`:${lineOf(agent, "Read `AGENTS.md`")}(?!\\d)`));

    // Pointers to sections, and reads of package AGENTS.md files, pass.
    const allowed = rootWith({
      ".claude/skills/ok/SKILL.md": SKILL("- `AGENTS.md` (in context): Limits, Boundaries"),
      ".claude/agents/ok.md": AGENT(
        "1. Read `packages/x/AGENTS.md`.\n2. Read the package `AGENTS.md` files.",
      ),
    });
    expect(checkContextBudget(allowed)).toEqual([]);

    // The real repo's skills and agents: nothing (the AGENTS.md size row is checked in AC-1).
    const realErrors = checkContextBudget(repoRoot).filter((e) =>
      /\.claude\/(skills|agents)\//.test(e),
    );
    expect(realErrors).toEqual([]);
  });

  it("AC-3: a rule file whose paths: is missing, empty or not a list of strings fails naming the file", async () => {
    const checkContextBudget = await load();
    const bad = [ruleFile(), ruleFile("[]"), ruleFile("src/**"), ruleFile("[1]"), "# Demo\n"];
    for (const rule of bad) {
      const errors = checkContextBudget(ruleRepo(rule));
      expect.soft(errors, `one error for ${JSON.stringify(rule)}`).toHaveLength(1);
      expect.soft(errors.join()).toContain(RULE);
      expect.soft(errors.join()).toMatch(/\bpaths\b/);
    }
  });

  it("AC-3: a glob that matches no tracked file fails naming the file and the glob; matching globs pass", async () => {
    const checkContextBudget = await load();

    // `untracked.ts` exists but is not tracked; `*` does not cross `/`.
    for (const glob of ["gone/**", "untracked.ts", "src/*.mjs", "src/{x,y}.ts"]) {
      const errors = checkContextBudget(ruleRepo(ruleFile(`["src/a.ts", "${glob}"]`)));
      expect.soft(errors, `one error for ${glob}`).toHaveLength(1);
      expect.soft(errors.join()).toContain(RULE);
      expect.soft(errors.join()).toContain(glob);
    }

    const good = ["src/**", "**/*.mjs", "src/*.ts", "src/{a,z}.ts", "**/*.{md,txt}", "docs/x.md"];
    expect(checkContextBudget(ruleRepo(ruleFile(JSON.stringify(good))))).toEqual([]);
  });

  it("AC-3: a rule file that AGENTS.md never names fails naming both", async () => {
    const checkContextBudget = await load();
    const errors = checkContextBudget(ruleRepo(ruleFile('["src/**"]'), "No pointer."));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(RULE);
    expect(errors[0]).toContain("AGENTS.md");
  });

  it("AC-3: the repo's Hooks, Guardrails and Pull requests sections name their rule files, which pass the check", async () => {
    const checkContextBudget = await load();
    const agents = readFileSync(join(repoRoot, "AGENTS.md"), "utf8");
    for (const [section, path] of [
      ["Hooks", ".claude/rules/hooks.md"],
      ["Guardrails", ".claude/rules/guardrails.md"],
      ["Pull requests", ".claude/rules/pr.md"],
    ] as const) {
      expect.soft(existsSync(join(repoRoot, path)), `${path} exists`).toBe(true);
      expect.soft(sectionText(agents, section), `AGENTS.md ${section}`).toContain(path);
    }
    expect(checkContextBudget(repoRoot)).toEqual([]);

    // AC-5 reads this file to load the rule.
    const hooks = readFileSync(join(repoRoot, ".claude/rules/hooks.md"), "utf8");
    const paths = parseFrontmatter(hooks).data["paths"] as string[];
    expect(paths.some((glob) => matchesGlob(".claude/hooks/merge-guard.mjs", glob))).toBe(true);

    // The pull request detail loads with the files it is about.
    const pr = readFileSync(join(repoRoot, ".claude/rules/pr.md"), "utf8");
    const prPaths = parseFrontmatter(pr).data["paths"] as string[];
    for (const file of [
      ".github/workflows/ci.yml",
      ".github/pull_request_template.md",
      "docs/github/ruleset-main.json",
    ]) {
      expect
        .soft(
          prPaths.some((glob) => matchesGlob(file, glob)),
          `pr.md paths match ${file}`,
        )
        .toBe(true);
    }
  });

  it("AC-4: Sessions names the three handoff triggers, and nothing in settings or Limits makes auto-compaction fire early", () => {
    const agents = readFileSync(join(repoRoot, "AGENTS.md"), "utf8");
    const settingsText = readFileSync(join(repoRoot, ".claude/settings.json"), "utf8");
    const settings = JSON.parse(settingsText) as Record<string, unknown>;

    // One Sessions rule: end at a handoff on any of the three triggers.
    const triggers = [
      /\bend/i,
      /handoff/i,
      /\bPR\b[^,.;]*\bopen\b|\bopen(s|ed)?\b[^,.;]*\bPR\b/i,
      /\bcompact(ion|ed|s)?\b/i,
      /\bhalf\b[^,.;]*\bwindow\b/i,
    ];
    const rules = sectionText(agents, "Sessions")
      .split("\n")
      .filter((l) => l.startsWith("- "));
    expect
      .soft(
        rules.filter((rule) => triggers.every((t) => t.test(rule))),
        "one Sessions rule ends at a handoff on PR open, compaction and half the window",
      )
      .toHaveLength(1);

    // Sessions stay short instead: Claude Code's default auto-compaction is only the last resort.
    expect.soft(Object.keys(settings), "settings.json").not.toContain("autoCompactWindow");
    expect
      .soft(Object.keys((settings["env"] as object | undefined) ?? {}), "settings.json env")
      .not.toContain("CLAUDE_AUTOCOMPACT_PCT_OVERRIDE");
    const limits = tableUnder(agents, "Limits").map((r) => r["Limit"] ?? "");
    expect
      .soft(
        limits.filter((l) => /auto-?compact/i.test(l)),
        "Limits rows",
      )
      .toEqual([]);
  });

  it("AC-6: the AGENTS.md size row is at most 18000, AGENTS.md has fewer than 200 lines, and the check passes", async () => {
    const checkContextBudget = await load();
    const agents = readFileSync(join(repoRoot, "AGENTS.md"), "utf8");

    const cap = tableUnder(agents, "Limits").find((r) => r["Limit"] === "AGENTS.md size")?.[
      "Value"
    ];
    expect.soft(cap, "the AGENTS.md size row is a plain integer").toMatch(/^\d+$/);
    expect.soft(Number(cap), "AGENTS.md size cap").toBeLessThanOrEqual(18000);
    const lines = agents.replace(/\n$/, "").split("\n").length;
    expect.soft(lines, "AGENTS.md lines").toBeLessThan(200);
    expect(checkContextBudget(repoRoot)).toEqual([]);
  });
});
