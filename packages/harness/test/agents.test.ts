import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AGENT_RULES, checkAgents, readAgent } from "../src/agents.js";
import { sectionText } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

const agentsDir = join(repoRoot, ".claude/agents");
const agentsMd = readFileSync(join(repoRoot, "AGENTS.md"), "utf8");
const NAMES = ["planner", "test-writer", "implementer", "refactorer", "reviewer"] as const;
const SECTIONS = ["Inputs", "Steps", "Never", "Stop and report if", "Report format"];

/** A valid agent file for `name`, with optional overrides. */
function agentFile(
  name: string,
  opts: { tools?: string; maxTurns?: number; skipSection?: string } = {},
): string {
  const rule = AGENT_RULES[name];
  const tools = opts.tools ?? rule?.tools.join(", ") ?? "Read";
  const maxTurns = opts.maxTurns ?? rule?.maxTurns ?? 10;
  const sections = SECTIONS.filter((s) => s !== opts.skipSection)
    .map((s) => `## ${s}\n\n- something\n`)
    .join("\n");
  return `---\nname: ${name}\ndescription: Does ${name} work.\ntools: ${tools}\nmodel: inherit\nmaxTurns: ${maxTurns}\n---\n\n# ${name}\n\n${sections}`;
}

describe("subagents", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("AC-1: exactly the five agents exist, each with complete frontmatter", () => {
    const errors = checkAgents(agentsDir, agentsMd).filter((e) =>
      /frontmatter|missing|unexpected/.test(e),
    );
    expect(errors).toEqual([]);
    for (const name of NAMES) {
      const agent = readAgent(join(agentsDir, `${name}.md`));
      expect(agent.name).toBe(name);
      expect(agent.description.length).toBeGreaterThan(0);
      expect(agent.tools.length).toBeGreaterThan(0);
      expect(agent.model).toMatch(/^(opus|sonnet|haiku)$/);
    }
  });

  it("AC-2: planner and reviewer cannot edit files, and planner has no Bash", () => {
    for (const name of ["planner", "reviewer"]) {
      const { tools } = readAgent(join(agentsDir, `${name}.md`));
      for (const tool of ["Edit", "Write", "MultiEdit", "NotebookEdit"]) {
        expect(tools, `${name} has ${tool}`).not.toContain(tool);
      }
    }
    expect(readAgent(join(agentsDir, "planner.md")).tools).not.toContain("Bash");
  });

  it("AC-3: no agent can start agents, and every tool is allowed for its agent", () => {
    for (const name of NAMES) {
      const { tools } = readAgent(join(agentsDir, `${name}.md`));
      expect(tools).not.toContain("Agent");
      expect(tools).not.toContain("Task");
      expect(tools.filter((t) => !AGENT_RULES[name]?.tools.includes(t))).toEqual([]);
    }
  });

  it("AC-4: maxTurns is 1-100 and matches the AGENTS.md Limits table", () => {
    for (const name of NAMES) {
      const { maxTurns } = readAgent(join(agentsDir, `${name}.md`));
      expect(Number.isInteger(maxTurns)).toBe(true);
      expect(maxTurns).toBeGreaterThanOrEqual(1);
      expect(maxTurns).toBeLessThanOrEqual(100);
    }
    expect(checkAgents(agentsDir, agentsMd).filter((e) => e.includes("maxTurns"))).toEqual([]);
  });

  it("AC-5: every agent body has the five required sections", () => {
    expect(checkAgents(agentsDir, agentsMd).filter((e) => e.includes("section"))).toEqual([]);
    expect(checkAgents(agentsDir, agentsMd)).toEqual([]);
  });

  it("AC-6: the key limits are stated in each agent's own sections", () => {
    const body = (name: string) => readFileSync(join(agentsDir, `${name}.md`), "utf8");
    const implementerNever = sectionText(body("implementer"), "Never").toLowerCase();
    for (const word of ["test", "fixture", "acceptance criteria"]) {
      expect(implementerNever, `implementer Never mentions ${word}`).toContain(word);
    }
    const testWriterNever = sectionText(body("test-writer"), "Never").toLowerCase();
    expect(testWriterNever).toContain("source");
    const reviewerInputs = sectionText(body("reviewer"), "Inputs").toLowerCase();
    expect(reviewerInputs).toContain("only");
    expect(reviewerInputs).toContain("spec path");
    expect(reviewerInputs).toContain("base ref");
  });

  it("AC-7: the checker reports an editing reviewer, a missing section and a maxTurns drift, by file", () => {
    const dir = mkdtempSync(join(tmpdir(), "agents-"));
    dirs.push(dir);
    writeFileSync(join(dir, "planner.md"), agentFile("planner", { skipSection: "Never" }));
    writeFileSync(join(dir, "test-writer.md"), agentFile("test-writer", { maxTurns: 99 }));
    writeFileSync(join(dir, "implementer.md"), agentFile("implementer"));
    writeFileSync(
      join(dir, "reviewer.md"),
      agentFile("reviewer", { tools: "Read, Grep, Glob, Bash, Edit" }),
    );

    const errors = checkAgents(dir, agentsMd);
    expect(errors.some((e) => e.startsWith("reviewer.md") && e.includes("Edit"))).toBe(true);
    expect(errors.some((e) => e.startsWith("planner.md") && e.includes("Never"))).toBe(true);
    expect(errors.some((e) => e.startsWith("test-writer.md") && e.includes("maxTurns"))).toBe(true);
    expect(errors.filter((e) => e.startsWith("implementer.md"))).toEqual([]);
  });

  it("AC-8: AGENTS.md Subagents section gives the order and the main-session rules", () => {
    const section = sectionText(agentsMd, "Subagents");
    const positions = NAMES.map((n) => section.indexOf(`\`${n}\``));
    expect(
      positions.every((p) => p >= 0),
      "all five named",
    ).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    const lower = section.toLowerCase();
    expect(lower).toContain("2 review rounds");
    expect(lower).toMatch(/maxturns[^\n]*partial/);
    expect(lower).toContain("a report is a claim, not proof");
  });
});
