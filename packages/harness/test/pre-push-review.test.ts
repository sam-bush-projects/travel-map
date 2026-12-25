import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

/** Text under the `###` heading named `heading` inside `text`, up to the next `###` or `##`. */
function subsection(text: string, heading: string): string {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.trim() === `### ${heading}`);
  if (start === -1) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^#{2,3} /.test(l) || l.startsWith("```"));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
}

describe("pre-push-review", () => {
  it("AC-9: AGENTS.md Hooks has review-record and review-gate rows, and Known gaps in .claude/rules/hooks.md names AI_BOOTSTRAP_REVIEW_GATE=off", () => {
    const agents = read("AGENTS.md");
    const hooks = tableUnder(agents, "Hooks").map((row) => row.Hook);
    expect(hooks).toContain("`review-record`");
    expect(hooks).toContain("`review-gate`");

    const rules = read(".claude/rules/hooks.md");
    const start = rules.indexOf("- Known gaps");
    const end = rules.indexOf("- Fixtures:");
    expect(start, "a `- Known gaps` bullet in .claude/rules/hooks.md").toBeGreaterThan(-1);
    expect(end, "a `- Fixtures:` bullet after it").toBeGreaterThan(start);
    expect(rules.slice(start, end)).toContain("AI_BOOTSTRAP_REVIEW_GATE=off");
  });

  it("AC-9: open-pr says the push is gated by review-gate and that a fix after the review needs a new review", () => {
    const steps = sectionText(read(".claude/skills/open-pr/SKILL.md"), "Steps");
    expect(steps).toContain("review-gate");
    expect(steps).toMatch(/new review/i);
  });

  it("AC-9: the reviewer Report format writes `- None` under an empty ### Blocking", () => {
    // The format is a fenced block holding its own `## Review:` heading, so take the rest of the file.
    const reviewer = read(".claude/agents/reviewer.md");
    const at = reviewer.indexOf("\n## Report format\n");
    expect(at, "a ## Report format section").toBeGreaterThan(-1);
    const format = reviewer.slice(at);
    const blocking = subsection(format, "Blocking");
    expect(blocking.trim(), "a ### Blocking heading in the Report format").not.toBe("");
    expect(blocking).toContain("- None");
  });

  it("AC-9: docs/setup.md has no human setup row for pre-push-review, and lists AC-10 as a pending live procedure", () => {
    const setup = read("docs/setup.md");
    const humanSetup = setup.slice(0, setup.indexOf("## Pending live procedures"));
    for (const name of ["review-gate", "review-record", "pre-push-review"]) {
      expect(humanSetup, name).not.toContain(name);
    }

    const pending = tableUnder(setup, "Pending live procedures");
    expect(pending.some((row) => row.Spec === "pre-push-review" && row.Criterion === "AC-10")).toBe(
      true,
    );
  });
});
