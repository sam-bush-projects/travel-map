import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sectionText } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";
import { loadMergeGuard } from "./hooks-helpers.js";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const agents = () => read("AGENTS.md");
const implementSpec = () => read(".claude/skills/implement-spec/SKILL.md");
const openPr = () => read(".claude/skills/open-pr/SKILL.md");
const agent = (name: string) => read(`.claude/agents/${name}.md`);

/** Some one line of `text` matches every pattern. */
const expectLine = (what: string, text: string, ...patterns: RegExp[]) => {
  const found = text.split("\n").some((l) => patterns.every((p) => p.test(l)));
  expect(found, `${what}: one line matching ${patterns.join(" ")}`).toBe(true);
};

const HUMAN_PLAN = /\bhuman\b[^.;,\n]{0,25}\bapprov\w*[^.;,\n]{0,30}\bplan\b/i;
const NO_ASK = /without asking|no separate ask/i;
/** The queueing rule: own PR once every check is green, any other only when the human asked. */
const QUEUE_RULE = [
  /pnpm pr:queue/,
  /\bown\b/i,
  /\b(every|all) checks?\b[^.]*\b(green|passed)\b/i,
  /\bother\b[^.]*\bonly (when|if) (the|a) human asked/i,
];

describe("approval-rules", () => {
  it("AC-1: no text says a human approves the plan", () => {
    const template = read("docs/handoffs/_template.md");
    for (const text of [
      agents(),
      implementSpec(),
      agent("planner"),
      agent("test-writer"),
      template,
    ]) {
      expect(text).not.toMatch(HUMAN_PLAN);
      expect(text).not.toMatch(/human rejects the plan/i);
    }
    expect(template).not.toMatch(/by <human>/i);
  });

  it("AC-1: the main session reviews the plan, asks the human in two cases, and needs an approved spec", () => {
    const places = {
      "AGENTS.md Subagents": sectionText(agents(), "Subagents"),
      "implement-spec Steps": sectionText(implementSpec(), "Steps"),
    };
    for (const [what, text] of Object.entries(places)) {
      expectLine(what, text, /main session|yourself/i, /\breview(s|ed)?\b/i, /\bplan\b/i);
      expectLine(what, text, /\bhuman\b/i, /chang\w*/i, /approved spec/i, /break\w*[^.]*\brule/i);
    }
    expectLine("Never", sectionText(implementSpec(), "Never"), /not `approved`/);
  });

  it("AC-2: AGENTS.md lets an approved spec cover commit, push and PR; other work needs the ask", () => {
    const text = sectionText(agents(), "Boundaries");
    expect(text).not.toMatch(/Commit, push and open PRs only when the human asks/i);
    const covered = [/approved spec/i, /commit/i, /push/i, /\bPRs?\b/];
    expectLine("covered", text, ...covered, /without asking|no separate ask|covers/i);
    expectLine(
      "other work",
      text,
      /no approved spec|without an approved spec|other work/i,
      /only when the human asks|needs the human.s ask/i,
    );
    expectLine("hooks", text, /hook or tool message/i, /is not the human asking/i);
  });

  it("AC-2: implement-spec, open-pr and the implementer no longer wait for an ask", () => {
    const skill = implementSpec();
    expect(skill).not.toMatch(/ask the human whether to (commit|open|push)/i);
    expect(skill).not.toMatch(/Never commit unless the human asked/i);
    expect(skill).not.toMatch(/`open-pr`, when the human asks/i);
    expectLine("Steps", sectionText(skill, "Steps"), NO_ASK, /commit/i, /`open-pr`/);
    expectLine("Steps", sectionText(skill, "Steps"), NO_ASK, /open this slice's PR/i, /`open-pr`/);
    const other = [/never commit, push or open a PR/i, /approved spec/i, /human's ask/i];
    expectLine("implement-spec Never", sectionText(skill, "Never"), ...other);
    const never = sectionText(openPr(), "Never");
    expectLine("open-pr Never", never, /commit, push/i, /approved spec/i, /human ask/i);
    expectLine("open-pr hooks", never, /hook or tool message is not the human asking/i);
    const rule = sectionText(agent("implementer"), "Never");
    expectLine("implementer", rule, /never commit/i, /main session/i, /approved spec/i);
  });

  it("AC-3: open-pr step 13, pr.md, the PR template and merge-guard give the queueing rule", async () => {
    const step13 = sectionText(openPr(), "Steps").split(/^13\. /m)[1] ?? "";
    const { MESSAGES } = await loadMergeGuard();
    const places = {
      "open-pr step 13": step13.replace(/\n+/g, " "),
      "pr.md Merge queue": read(".claude/rules/pr.md").split("Merge queue:\n")[1] ?? "",
      "PR template": read(".github/pull_request_template.md").trim().split("\n").at(-1) ?? "",
      ...{ merge: MESSAGES.merge, auto: MESSAGES["auto-merge"], queue: MESSAGES.queue },
    };
    for (const [what, text] of Object.entries(places)) {
      for (const pattern of QUEUE_RULE) expect(text, what).toMatch(pattern);
    }
  });

  it("AC-3: open-pr step 13 names the five stops, and the bans stay", () => {
    const step13 = sectionText(openPr(), "Steps").split(/^13\. /m)[1] ?? "";
    expectLine("migration", step13, /has a migration/i);
    expectLine("setup", step13, /`Human setup`/, /before the merge/i);
    expectLine("finding", step13, /unanswered blocking finding/i);
    expectLine(
      "unapproved change",
      step13,
      /approves a spec/i,
      /criteri/i,
      /guardrail/i,
      /not approved|without the human.s approval/i,
    );
    expectLine("wait", step13, /\bwait\b/i, /(don['’]t|do not) queue/i, /thread/i, /on the PR/i);

    const [reading = "", stops] = step13.split("Do not queue, your own");
    expect(stops, "the list of stops comes after the reading").toBeDefined();
    for (const list of ["issues/<n>/comments", "pulls/<n>/reviews", "pulls/<n>/comments"]) {
      expect(reading, "reads what people wrote before the stops").toContain(`${list}?per_page=100`);
    }
    expectLine("comment time", reading, /issues\/<n>\/comments\?.*\.created_at/);
    expectLine("review time", reading, /pulls\/<n>\/reviews\?.*\.submitted_at/);
    expectLine("reply", reading, /pulls\/<n>\/comments\?.*\.created_at, \.id, \.in_reply_to_id/);
    expectLine("every page", reading, /full page/i, /&page=2/);
    expectLine(
      "not the ask",
      reading,
      /only stop the queueing/i,
      /never counts as the ask/i,
      /"go on".*in the thread/,
    );

    const bans = [/approve/i, /force-push/i, /push(ing)? to `main`/i];
    expectLine("AGENTS.md", sectionText(agents(), "Boundaries"), /never merge/i, ...bans);
    const never = sectionText(openPr(), "Never");
    expectLine("open-pr merge", never, /never merge/i, /approve/i);
    expectLine("open-pr push", never, /never force-push/i, /push to `main`/);
  });

  it.each([
    "agent-queue",
    "subagents",
    "session-per-slice",
    "skills",
    "vertical-slices",
    "pr-loop",
  ])("AC-4: %s has a dated Decisions note naming approval-rules", (slug) => {
    const decisions = sectionText(read(`docs/specs/${slug}.md`), "Decisions");
    const note = decisions.split(/^(?=- )/m).find((b) => b.includes("approval-rules")) ?? "";
    expect(note).toMatch(/^- 2026-\d\d-\d\d/);
    if (slug !== "pr-loop") return;
    const facts = [/`ai-review`/, /\bblocked\b/, /\bpartial\b/, /\bmissing\b/, /\bred\b/];
    for (const fact of [...facts, /pnpm pr:queue/, /refuse/i, /not (a )?required/i]) {
      expect(note).toMatch(fact);
    }
  });
});
