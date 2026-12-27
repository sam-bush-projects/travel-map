import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseFrontmatter, sectionText } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

/** The checker under test. Loaded per test, so each test fails on its own. */
const load = async () => {
  const mod = (await import("../src/specs.js")) as Record<string, unknown>;
  const check = mod["checkSpecEvidence"];
  expect(typeof check, "src/specs.ts exports checkSpecEvidence()").toBe("function");
  return {
    check: check as (specsDir: string, agentsMd: string) => string[],
    legacy: mod["LEGACY_NO_EVIDENCE"] as readonly string[] | undefined,
  };
};

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const good = read("packages/harness/test/fixtures/evidence/good.md");

const LIMITS_MD = `## Limits

| Limit                | Value | Set in                          |
| -------------------- | ----- | ------------------------------- |
| Trend source max age | 12    | \`packages/harness/src/specs.ts\` |
`;

/** `text` with one edit, which must change something. */
function edit(text: string, from: string | RegExp, to: string): string {
  const changed = text.replace(from, to);
  expect(changed, `the edit ${String(from)} applies`).not.toBe(text);
  return changed;
}

/** Runs the checker on a directory holding only `text`, as `<slug>.md`. */
async function run(text: string, agentsMd = LIMITS_MD, slug = "good"): Promise<string[]> {
  const { check } = await load();
  const dir = mkdtempSync(join(tmpdir(), "evidence-"));
  try {
    writeFileSync(join(dir, `${slug}.md`), text);
    return check(dir, agentsMd);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** `good` without the first question's table. */
const noTable = () => edit(good, /(?:^ +\|.*\n)+/m, "");

/** Whitespace runs as one space, so rewrapping and table padding don't matter. */
const flat = (text: string) => text.replace(/\s+/g, " ");

/** The fenced template under an agent's `## Report format`, which has its own `##` headings. */
const reportFormat = (path: string) =>
  /^## Report format\n+```markdown\n([\s\S]*?)^```/m.exec(read(path))?.[1] ?? "";

const Q1A = 'good: open question 1 row "A. Twelve months"';
const Q2 = "good: open question 2";

describe("evidence-based-recommendations", () => {
  it("AC-1: a question with no options table, or another header, is an error", async () => {
    const wanted = ["good: open question 1 has no options table"];
    expect(await run(noTable())).toEqual(wanted);
    expect(await run(edit(good, "| Basis ", "| Why "))).toEqual(wanted);
  });

  it("AC-1: the good fixture, escaped pipe included, gives no errors", async () => {
    expect(await run(good)).toEqual([]);
  });

  it("AC-1: a spec with no open questions passes without evidence-date", async () => {
    const none = "---\nstatus: approved\n---\n\n## Open questions\n\nNone open.\n";
    expect(await run(none)).toEqual([]);
  });

  it("AC-1: `None open.` below the template's guide text is no open question", async () => {
    const guide = sectionText(read("docs/specs/_template.md"), "Open questions")
      .split(/^- /m)[0]
      ?.trim();
    expect(guide, "the template has guide text above its first question").toContain("None open.");
    const text = `---\nstatus: approved\n---\n\n## Open questions\n\n${guide}\n`;
    expect(await run(`${text}\nNone open.\n`)).toEqual([]);
    expect(await run(text), "the guide text alone doesn't answer").toContain(
      "good: open question 1 has no options table",
    );
  });

  it.each([
    "1. Which cap?",
    "* Which cap?",
    "Which cap?",
    "1. Which cap\n\nNone open.",
    "2) Which cap\n\nNone open.",
    "* Which cap\n\nNone open.",
    "+ Which cap\n\nNone open.",
    "Guide text.\n\n  - Which cap\n\nNone open.",
    "### Which cap\n\nNone open.",
    "| Option | Basis |\n\nNone open.",
    "**Which cap?**\n\nNone open.",
    "**Cap value.** → default: A.\n\nNone open.",
    "Guide text.\n\nNone open except the cap.",
  ])("AC-1: a question that is not a `- ` bullet (%j) is not skipped", async (question) => {
    const text = `---\nevidence-date: 2026-12-17\n---\n\n## Open questions\n\n${question}\n`;
    expect(await run(text)).toEqual(["good: open question 1 has no options table"]);
  });

  it("AC-1: the repo's specs pass, exempt only by name, this spec not among them", async () => {
    const { check, legacy } = await load();
    expect(legacy).toContain("hooks");
    expect(legacy).not.toContain("evidence-based-recommendations");
    expect(await run(noTable(), LIMITS_MD, "hooks")).toEqual([]);
    expect(check(join(repoRoot, "docs/specs"), read("AGENTS.md"))).toEqual([]);
  });

  it.each([0, 2])("AC-2: %i (recommended) rows is an error", async (count) => {
    const text =
      count === 0
        ? edit(good, "A. Measured (recommended)", "A. Measured")
        : edit(good, "B. Vendor default", "B. Vendor default (recommended)");
    expect(await run(text)).toEqual([`${Q2} needs exactly one (recommended) row, found ${count}`]);
  });

  it.each(["opinion", ""])('AC-2: the basis "%s" is unknown', async (label) => {
    const text = edit(good, /(B\. Six months\s*\|\s*)judgment/, `$1${label}`);
    expect(await run(text)).toEqual([
      `good: open question 1 row "B. Six months" has unknown basis "${label}"`,
    ]);
  });

  it.each([
    [
      "practice with no link",
      "https://example.com/docs/limits",
      "The docs",
      "B. Vendor default",
      "practice",
    ],
    ["data with no backtick span", /`grep.*-l`/, "grep", "A. Measured", "data"],
  ])("AC-2: %s has no source", async (_name, from, to, option, label) => {
    expect(await run(edit(good, from, to))).toEqual([
      `${Q2} row "${option}" (${label}) has no source`,
    ]);
  });

  it.each([
    ["no link", /https:\S+radar /, ""],
    ["a link but no date", " (2025-12)", ""],
  ])("AC-2: a trend source with %s has no source", async (_name, from, to) => {
    expect(await run(edit(good, from, to))).toEqual([`${Q1A} (trend) has no source`]);
  });

  it.each(["", "evidence-date: YYYY-MM-DD\n"])(
    "AC-2: frontmatter without a real evidence-date (%j) is an error",
    async (line) => {
      const text = edit(good, "evidence-date: 2026-12-17\n", line);
      expect(await run(text)).toEqual(["good: frontmatter has no evidence-date"]);
    },
  );

  it.each([
    ["13 months old", "(2025-11)"],
    ["the oldest of two dates", "(2026-04, 2025-11)"],
  ])("AC-3: a trend source %s is too old", async (_name, dates) => {
    expect(await run(edit(good, "(2025-12)", dates))).toEqual([
      `${Q1A} trend source dated 2025-11 is older than 12 months before evidence-date`,
    ]);
  });

  it("AC-3: a source exactly 12 months old passes, and fails when the Limits row says 11", async () => {
    expect(await run(good)).toEqual([]);
    expect(await run(good, edit(LIMITS_MD, "| 12 ", "| 11 "))).toEqual([
      `${Q1A} trend source dated 2025-12 is older than 11 months before evidence-date`,
    ]);
  });

  it("AC-3: a date inside a command is not the trend source's date", async () => {
    expect(await run(edit(good, "(2025-12)", "(2025-12), `x --since 2020-01-01`"))).toEqual([]);
  });

  it("AC-3: with no Limits row, that is the only error", async () => {
    expect(await run(noTable(), "## Limits\n")).toEqual([
      'evidence: AGENTS.md Limits has no "Trend source max age" row',
    ]);
  });

  it("AC-4: the evidence doc, the spec template and AGENTS.md Conventions are in place", () => {
    const doc = read("docs/evidence.md");
    for (const label of ["data", "practice", "trend", "judgment"])
      expect(doc, `evidence.md defines ${label}`).toMatch(
        new RegExp(`^(\\||-)\\s*\\**\`${label}\``, "m"),
      );
    const template = read("docs/specs/_template.md");
    expect(parseFrontmatter(template).data).toHaveProperty(["evidence-date"]);
    expect(sectionText(template, "Open questions").replace(/ +/g, " ")).toContain(
      "| Option | Basis | Evidence | Source |",
    );
    expect(sectionText(read("AGENTS.md"), "Conventions")).toContain("docs/evidence.md");
  });

  it.each([
    [".claude/skills/write-spec/SKILL.md", ["Steps", "Report"]],
    [".claude/skills/implement-spec/SKILL.md", ["Steps"]],
    [".claude/agents/planner.md", ["Steps"]],
  ])("AC-5: %s asks with the evidence table and says when it is judgment", (path, sections) => {
    const text = sections.map((name) => flat(sectionText(read(path), name)));
    expect(text.join(), `${path} names the table's doc`).toContain("docs/evidence.md");
    for (const part of text) {
      expect(part, `${path} shows the table`).toMatch(/\b(options|the) table\b/);
      expect(part, `${path} says judgment out loud`).toContain("it is judgment");
    }
  });

  it("AC-5: the planner's report format has the options table", () => {
    expect(flat(reportFormat(".claude/agents/planner.md"))).toContain(
      "| Option | Basis | Evidence | Source |",
    );
  });

  it.each(["Blocking", "Should fix"])(
    "AC-6: the reviewer's report format has a Basis: line under %s",
    (heading) => {
      const part = reportFormat(".claude/agents/reviewer.md")
        .split(/^### /m)
        .find((text) => text.startsWith(`${heading}\n`));
      expect(part, `the report format has ### ${heading}`).toBeDefined();
      expect(part).toMatch(/^\s*(- )?Basis:/m);
    },
  );

  it("AC-6: a reviewer step makes a bad source in a new spec option a Should fix", () => {
    const steps = sectionText(read(".claude/agents/reviewer.md"), "Steps").split(/^(?=\d+\. )/m);
    const step = flat(steps.find((text) => text.includes("docs/evidence.md")) ?? "");
    expect(step, "a reviewer step names docs/evidence.md").not.toBe("");
    expect(step).toMatch(/\bnew\b/i);
    expect(step).toMatch(/\b(missing|no|without)\b[^.]*\bsource|\bsource\b[^.]*\bmissing\b/i);
    for (const part of ["Trend source max age", "default:", "(recommended)", "Should fix"])
      expect(step).toContain(part);
  });

  it("AC-7: the retro template tables each lesson's retro:collect measure and this week's value", () => {
    const changes = flat(sectionText(read("docs/retros/_template.md"), "Changes made"));
    expect(changes).toContain("| Lesson | Measure | This week |");
    expect(changes, "the measure is a collector column").toContain("retro:collect");
  });

  it("AC-7: the retro template's Data compares each measure with the previous retro", () => {
    const data = sectionText(read("docs/retros/_template.md"), "Data");
    expect(flat(data)).toContain("| Lesson | Measure | Value then | Value now |");
    const lines = data.split("\n");
    const line = lines.find((text) => /\b(previous|last)\b[^.]*\bretro\b/i.test(text));
    expect(line, "a Data line names the previous retro").toBeDefined();
    expect(line).toMatch(/\bmeasure/i);
  });

  it.each([
    [
      "names each lesson's column and its value this week",
      [/\blesson/i, /retro:collect/, /\bcolumn\b/i, /\bvalue\b/i, /\bthis week\b/i],
    ],
    [
      "compares the value with the previous retro's",
      [/\bcompare/i, /\b(previous|last)\b[^.]*\bretro\b/i, /\b(measure|value)/i],
    ],
  ])("AC-7: a retro step %s", (name, wanted) => {
    const steps = sectionText(read(".claude/skills/retro/SKILL.md"), "Steps")
      .split(/^(?=\d+\. )/m)
      .map(flat);
    const found = steps.some((step) => wanted.every((part) => part.test(step)));
    expect(found, `one Steps item ${name}`).toBe(true);
  });
});
