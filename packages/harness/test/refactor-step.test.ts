import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkAgents, limitsMaxTurns, readAgent } from "../src/agents.js";
import { sectionText, tableUnder } from "../src/markdown.js";
import { checkModels } from "../src/models.js";
import { repoRoot } from "../src/repo.js";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const agentsDir = join(repoRoot, ".claude/agents");
const agentsMd = read("AGENTS.md");
const ORDER = ["planner", "test-writer", "implementer", "refactorer", "reviewer"];
const TOOLS = ["Read", "Grep", "Glob", "Edit", "Write", "Bash"];

const refactorer = () => readAgent(join(agentsDir, "refactorer.md"));
const section = (title: string) => sectionText(refactorer().body, title).toLowerCase();

/** The numbered steps of the implement-spec skill, each with its continuation lines. */
const skillSteps = () =>
  sectionText(read(".claude/skills/implement-spec/SKILL.md"), "Steps")
    .split(/^(?=\d+\. )/m)
    .filter((step) => /^\d+\. /.test(step));

/** Index of the first step that runs `name`, or -1. */
const runStep = (steps: string[], name: string) =>
  steps.findIndex((step) => new RegExp(`\\brun (the )?\`${name}\``, "i").test(step));

describe("refactor-step", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("AC-1: refactorer.md passes checkAgents() and checkModels(), with its tools, turns and rows", () => {
    expect(checkAgents(agentsDir, agentsMd)).toEqual([]);
    expect(checkModels(repoRoot)).toEqual([]);
    const agent = refactorer();
    expect([...agent.tools].sort()).toEqual([...TOOLS].sort());
    expect(agent.maxTurns).toBe(30);
    expect(limitsMaxTurns(agentsMd).get("refactorer")).toBe(30);
    const row = tableUnder(read("docs/models.md"), "Agents").find(
      (r) => r["Runs"]?.replaceAll("`", "") === "refactorer",
    );
    expect(row, "docs/models.md row for refactorer").toBeDefined();
    expect([row?.["Model"], row?.["Effort"]]).toEqual(["sonnet", "medium"]);
  });

  it("AC-1: an agents folder without refactorer.md is reported as missing it", () => {
    const dir = mkdtempSync(join(tmpdir(), "agents-"));
    dirs.push(dir);
    for (const file of readdirSync(agentsDir)) {
      if (file !== "refactorer.md") copyFileSync(join(agentsDir, file), join(dir, file));
    }
    expect(checkAgents(dir, agentsMd)).toContain(`refactorer.md: missing from ${dir}`);
  });

  it("AC-2: Inputs name the spec path, the slice and the base ref, and no plan", () => {
    const inputs = section("Inputs");
    for (const input of ["spec path", "slice", "base ref"]) expect(inputs).toContain(input);
    expect(inputs).toMatch(/\b(no|not|never)\b[^.\n]*\bplan\b/);
  });

  it("AC-2: Steps name the four lenses, start from a passing check and undo a red change", () => {
    const steps = section("Steps");
    for (const lens of [/\breuse\b/, /\bsimplif/, /\befficien/, /\blevel\b/]) {
      expect(steps).toMatch(lens);
    }
    expect(steps).toMatch(/pnpm check[^\n]*\bpass|\bpass[^\n]*pnpm check/);
    const undo = steps.split("\n").filter((line) => /\b(undo|revert)/.test(line));
    expect(
      undo.some((line) => /\b(red|fail)/.test(line)),
      "a step undoes a change that turns a test red",
    ).toBe(true);
  });

  it.each(["refactorer.md", "reviewer.md"])(
    "AC-2: %s reads the slice's diff without the changes only main made",
    (file) => {
      const steps = sectionText(readAgent(join(agentsDir, file)).body, "Steps");
      const diffs = [...steps.matchAll(/`(git diff[^`]*<base>[^`]*)`/g)].map((m) => m[1]);
      expect(diffs).toContain("git diff --merge-base <base>");
      // A plain `git diff <base>` shows main's newer commits, reversed, as part of the slice.
      expect(diffs.filter((d) => !/--merge-base <base>|<base>\.\.\.HEAD/.test(d ?? ""))).toEqual(
        [],
      );
    },
  );

  it("AC-2: Never forbids test, spec, behaviour, dependency and out-of-diff changes", () => {
    const never = section("Never");
    for (const forbidden of [
      /\btests?\b/,
      /\bfixtures?\b/,
      /\bspecs?\b/,
      /acceptance criteria/,
      /behaviou?r/,
      /dependenc/,
      /outside[^\n]*\bdiff\b|\bnot (already )?in the slice'?s diff/,
    ]) {
      expect(never).toMatch(forbidden);
    }
  });

  it("AC-3: implement-spec runs the five agents in order", () => {
    const steps = skillSteps();
    const positions = ORDER.map((name) => runStep(steps, name));
    for (const [i, name] of ORDER.entries()) {
      expect(positions[i], `a step runs \`${name}\``).toBeGreaterThanOrEqual(0);
    }
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("AC-3: the AGENTS.md Subagents list names the five agents in order", () => {
    const listed = sectionText(agentsMd, "Subagents")
      .split("\n")
      .flatMap((line) => /^\d+\. `([a-z-]+)`/.exec(line)?.[1] ?? []);
    expect(listed).toEqual(ORDER);
  });

  it("AC-3: the refactorer step runs once per slice, can be skipped and never blocks the review", () => {
    const steps = skillSteps();
    const step = steps[runStep(steps, "refactorer")]?.toLowerCase() ?? "";
    expect(step, "a step runs `refactorer`").not.toBe("");
    expect(step).toMatch(/\bonce\b[^.\n]*\bslice\b/);
    expect(step).toMatch(/skip[^.\n]*\bno source\b|\bno source\b[^.\n]*skip/);
    expect(step).toMatch(/\bfail/);
    expect(step).toMatch(/\bundo|\brestore|\bput[^.\n]*\bback\b/);
    expect(step).toMatch(
      /\b(go on|goes on|continue|proceed)\b[^.\n]*\breview|\breview(er)?\b[^.\n]*\bstill\b/,
    );
  });

  it("AC-7: implement-spec runs refactor:check before and after the refactorer, and --undo on failure", () => {
    const steps = skillSteps();
    const lines = (steps[runStep(steps, "refactorer")] ?? "").split("\n");
    const at = (pattern: RegExp) => lines.findIndex((line) => pattern.test(line));
    const before = at(/pnpm refactor:check --start\b/);
    const after = at(/pnpm refactor:check <[^>]+>/);
    expect(before, "a line runs `pnpm refactor:check --start`").toBeGreaterThanOrEqual(0);
    expect(after, "a later line runs `pnpm refactor:check <tree>`").toBeGreaterThan(before);
    expect(lines[before]).toMatch(/\bbefore\b/i);
    expect(lines[after]).toMatch(/\bafter\b/i);
    const undo = lines.filter((line) => /pnpm refactor:check --undo <[^>]+>/.test(line));
    expect(
      undo.some((line) => /\bfail/i.test(line)),
      "a line runs `pnpm refactor:check --undo <tree>` on failure",
    ).toBe(true);
    const { scripts } = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    expect(scripts["refactor:check"]).toBe("node scripts/refactor-check.mjs");
  });

  it.each([".claude/skills/open-pr/SKILL.md", ".github/pull_request_template.md"])(
    "AC-7: %s has the Refactor: line under Commands run",
    (path) => {
      const commands = /^ *## Commands run\n([\s\S]*?)^ *## Migrations/m.exec(read(path))?.[1];
      expect(commands, "a Commands run section").toBeDefined();
      expect(commands).toMatch(/^ *- Refactor: \S/m);
    },
  );
});
