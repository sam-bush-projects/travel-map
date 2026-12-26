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

  it.each(["1. Which cap?", "* Which cap?", "Which cap?"])(
    "AC-1: a question that is not a `- ` bullet (%s) is not skipped",
    async (question) => {
      const text = `---\nevidence-date: 2026-12-17\n---\n\n## Open questions\n\n${question}\n`;
      expect(await run(text)).toEqual(["good: open question 1 has no options table"]);
    },
  );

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
});
