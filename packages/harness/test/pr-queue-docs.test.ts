import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ASK_RULES, checkGuardrails, EXCLUDED_COMMANDS } from "../src/guardrails.js";
import { parseFrontmatter, sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const skill = () => read(".claude/skills/open-pr/SKILL.md");
const line = (text: string, part: string) => text.split("\n").find((l) => l.includes(part)) ?? "";
const expectAll = (text: string, ...patterns: RegExp[]) => {
  for (const pattern of patterns) expect(text).toMatch(pattern);
};
/** Own PR once every check is green; any other only when the human asked (approval-rules). */
const OWN = /\bown\b/i;
const GREEN = /\b(every|all) checks?\b[^.]*\b(green|passed)\b/i;
const OTHER = /\bother\b[^.]*\bonly (when|if) (the|a) human asked/i;

describe("agent-queue", () => {
  it("AC-5: AGENTS.md allows queueing only through pnpm pr:queue: its own green PR, others when asked", () => {
    const agents = read("AGENTS.md");
    expect(agents).not.toMatch(/agents never queue|A human queues each PR/i);
    const boundaries = sectionText(agents, "Boundaries");
    expectAll(line(boundaries, "Never merge"), /approve/, /push to `main`/);
    expectAll(
      line(boundaries, "pnpm pr:queue"),
      /Never enable auto-merge or queue a PR, except/,
      OWN,
      GREEN,
      OTHER,
    );
    const pulls = sectionText(agents, "Pull requests");
    expectAll(pulls, /Agents never merge or approve/);
    const queue = line(pulls, "**Merge queue:**");
    expect(queue).not.toMatch(/agents never do/);
    expectAll(queue, /only with `pnpm pr:queue <n>`/, OWN, GREEN, OTHER, /step 13/);
    expectAll(line(sectionText(agents, "Commands"), "pnpm pr:queue"), OWN, /\bask/i);
    const row = tableUnder(agents, "Skills").find((r) => r.Skill === "`open-pr`");
    expect(row?.["Use when"]).toMatch(/queue/);
  });

  it("AC-5: open-pr step 13 queues its own green PR, others on the human's ask, and names what stops it", () => {
    const steps = sectionText(skill(), "Steps");
    expectAll(
      steps.split(/^13\. /m)[1] ?? "",
      /pnpm pr:queue <n>/,
      OWN,
      /human.*ask/i,
      /project chat/i,
      /comment/i,
      /another agent/i,
      /holds only in[^.]*thread/i,
      /migration/i,
      /`Human setup`[^.]*before the merge/i,
      /unanswered blocking finding/i,
      /not queued yet/i,
    );
    expectAll(steps.split(/^9\. /m)[1]?.split(/^10\. /m)[0] ?? "", /step 13/);
    expect(parseFrontmatter(skill()).data.description).toMatch(/queue/i);
    const never = sectionText(skill(), "Never");
    expectAll(line(never, "Never merge"), /approve/);
    expectAll(line(never, "auto-merge"), /pnpm pr:queue/, OWN, GREEN, OTHER);
    expectAll(never, /push to `main`/);
  });

  it("AC-5: the PR template footer and open-pr's copy allow only pnpm pr:queue", () => {
    const footer = read(".github/pull_request_template.md").trim().split("\n").at(-1) ?? "";
    expectAll(
      footer,
      /never merge or approve/i,
      /enable auto-merge only through `pnpm pr:queue`/,
      OWN,
      GREEN,
      OTHER,
    );
    expect(
      skill()
        .split("\n")
        .map((l) => l.trim()),
    ).toContain(footer);
  });

  it("AC-5: settings run pnpm pr:queue outside the sandbox after asking, and pass checkGuardrails()", () => {
    const text = read(".claude/settings.json");
    const settings = JSON.parse(text) as {
      sandbox: { excludedCommands: string[] };
      permissions: { ask: string[] };
    };
    expect(settings.sandbox.excludedCommands).toContain("pnpm pr:queue *");
    expect(settings.permissions.ask).toContain("Bash(pnpm pr:queue*)");
    expect(EXCLUDED_COMMANDS).toContain("pnpm pr:queue *");
    expect(ASK_RULES).toContain("Bash(pnpm pr:queue*)");
    expect(checkGuardrails(text)).toEqual([]);
  });
});
