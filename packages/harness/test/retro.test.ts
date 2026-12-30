import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { headings, parseFrontmatter, sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

/** Reads a repo file. Called inside each test, so a missing file fails only its criterion. */
const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

const WORKFLOW = ".github/workflows/retro.yml";
const SKILL = ".claude/skills/retro/SKILL.md";
const SECTIONS = ["Read first", "Steps", "Never", "Stop and report if", "Report"];
const TEMPLATE_HEADINGS = ["Data", "Hand fixes", "Root causes", "Changes made", "Follow-up specs"];

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
}
interface Job {
  permissions?: unknown;
  "timeout-minutes"?: number;
  steps: Step[];
}
interface Workflow {
  on: Record<string, unknown>;
  permissions?: unknown;
  jobs: Record<string, Job>;
}

/** Major version of a `uses: owner/repo@vN` reference, or NaN. */
function majorVersion(uses: string): number {
  const match = /@v(\d+)/.exec(uses);
  return match?.[1] ? Number(match[1]) : Number.NaN;
}

/** Header cells of the first table under the `##` heading, even when it has no rows. */
function tableHeader(markdown: string, heading: string): string[] {
  const line = sectionText(markdown, heading)
    .split("\n")
    .find((l) => l.trim().startsWith("|"));
  if (!line) return [];
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

describe("learning-loop", () => {
  it("AC-7: retro.yml triggers, permissions, timeout, checkout, collector step, issue title, no anthropics/ action and only GITHUB_TOKEN", () => {
    const raw = read(WORKFLOW);
    const workflow = parse(raw) as Workflow;

    expect(Object.keys(workflow.on).sort(), "triggers").toEqual(
      ["schedule", "workflow_dispatch"].sort(),
    );
    const schedule = workflow.on.schedule as Array<{ cron?: string }>;
    expect(
      schedule.map((s) => s.cron),
      "Mondays at 15:00 UTC",
    ).toEqual(["0 15 * * 1"]);

    const jobs = Object.values(workflow.jobs);
    expect(jobs, "one job").toHaveLength(1);
    const job = jobs[0] as Job;
    const permissions = job.permissions ?? workflow.permissions;
    expect(permissions, "permissions exactly").toEqual({
      contents: "read",
      issues: "write",
      "pull-requests": "read",
      actions: "read",
      checks: "read",
    });
    if (job.permissions !== undefined && workflow.permissions !== undefined) {
      expect(workflow.permissions, "top-level permissions grant no more").toEqual(job.permissions);
    }
    expect(job["timeout-minutes"], "job timeout").toBe(10);

    const checkout = job.steps.find((s) => s.uses?.startsWith("actions/checkout@"));
    expect(checkout, "an actions/checkout step").toBeDefined();
    expect(majorVersion(checkout?.uses ?? ""), "checkout v7 or later").toBeGreaterThanOrEqual(7);

    const runs = job.steps.map((s) => s.run ?? "");
    expect(
      runs.some((r) => r.includes("scripts/retro-collect.mjs") && r.includes("--since")),
      "a step runs scripts/retro-collect.mjs with --since",
    ).toBe(true);
    expect(
      runs.some((r) => /--title\s+["']Retro: week of/.test(r)),
      'a step opens the issue with --title "Retro: week of …"',
    ).toBe(true);

    for (const step of job.steps) {
      expect(step.uses ?? "", "no anthropics/ action").not.toMatch(/^anthropics\//);
    }
    const secrets = [...raw.matchAll(/secrets\.([A-Za-z0-9_]+)/g)].map((m) => m[1]);
    expect(
      secrets.every((s) => s === "GITHUB_TOKEN"),
      `only GITHUB_TOKEN: ${secrets.join(", ")}`,
    ).toBe(true);
  });

  it("AC-8: the retro skill has the five sections, its Steps in order and the three Never rules", () => {
    const text = read(SKILL);
    const { data, body } = parseFrontmatter(text);
    expect(data.name, "frontmatter name").toBe("retro");
    expect(String(data.description ?? ""), "description").toContain("Use when");
    const found = headings(body, 2);
    for (const section of SECTIONS) expect(found, `## ${section}`).toContain(section);

    const steps = sectionText(text, "Steps");
    const order: Array<[string, RegExp]> = [
      ["collect the data (Retro: issue or pnpm retro:collect)", /pnpm retro:collect/],
      ["ask the human which tasks they fixed or steered by hand", /fixed or steered by hand/i],
      ["find the root cause", /root cause/i],
      ["write docs/retros/<YYYY>-W<ww>.md", /docs\/retros\/<YYYY>-W<ww>\.md/],
      ["from the template", /docs\/retros\/_template\.md/],
      ["small fixes in the retro's PR through open-pr", /`open-pr`/],
      ["behaviour changes through write-spec", /`write-spec`/],
      ["add to the lessons log", /lessons log/i],
    ];
    let from = 0;
    for (const [what, pattern] of order) {
      const match = pattern.exec(steps.slice(from));
      expect(match, `Steps ${what}, after the previous step`).not.toBeNull();
      from += (match?.index ?? 0) + (match?.[0].length ?? 0);
    }
    expect(steps, "Steps read the weekly issue").toContain("Retro:");

    const never = sectionText(text, "Never")
      .split("\n")
      .filter((l) => l.trim() !== "");
    expect(
      never.some((l) => /edit/i.test(l) && /\btests?\b/i.test(l) && /pass/i.test(l)),
      "Never: edit a test to make it pass",
    ).toBe(true);
    expect(
      never.some((l) => /weaken/i.test(l) && /guardrail/i.test(l) && /human/i.test(l)),
      "Never: weaken a guardrail without the human agreeing",
    ).toBe(true);
    expect(
      never.some((l) => /edit/i.test(l) && /acceptance criteria/i.test(l) && /spec/i.test(l)),
      "Never: edit an approved spec's acceptance criteria",
    ).toBe(true);
  });

  it("AC-9: docs/retros/README.md has the lessons log table; _template.md has the five ## headings in order", () => {
    const readme = read("docs/retros/README.md");
    expect(tableHeader(readme, "Lessons log"), "lessons log columns").toEqual([
      "Date",
      "Lesson",
      "Encoded in",
      "Link",
    ]);
    // tableUnder parses the same table; every row it finds has the four columns.
    for (const r of tableUnder(readme, "Lessons log")) {
      expect(Object.keys(r)).toEqual(["Date", "Lesson", "Encoded in", "Link"]);
    }

    const template = read("docs/retros/_template.md");
    expect(headings(template, 2), "template ## headings").toEqual(TEMPLATE_HEADINGS);
  });

  it("AC-10: AGENTS.md documents the learning loop, the retro skill row and the pnpm retro:collect command", () => {
    const agentsMd = read("AGENTS.md");

    const loop = sectionText(agentsMd, "Learning loop");
    for (const name of ["pnpm retro:collect", "retro.yml", "`retro`", "docs/retros/"]) {
      expect(loop, `Learning loop names ${name}`).toContain(name);
    }

    const skillRows = tableUnder(agentsMd, "Skills");
    expect(
      skillRows.some((r) => r.Skill === "`retro`"),
      "Skills table has a `retro` row",
    ).toBe(true);

    const commands = sectionText(agentsMd, "Commands");
    const block = /```sh\n([\s\S]*?)```/.exec(commands)?.[1] ?? "";
    expect(
      block.split("\n").some((l) => l.trim().startsWith("pnpm retro:collect")),
      "Commands block lists pnpm retro:collect",
    ).toBe(true);
  });
});

/**
 * A `date` whose clock reads $FAKE_NOW: without -d, or with a relative one, it starts
 * from then. The real `date` does the rest.
 */
const DATE_STUB = `#!${process.execPath}
const args = process.argv.slice(2).map((a) => a.replace(/^--date=/, "-d"));
let at = args.findIndex((a) => a.startsWith("-d"));
if (at === -1) args.unshift("-d", process.env.FAKE_NOW), (at = 0);
else {
  const value = args[at] === "-d" ? args[at + 1] : args[at].slice(2);
  const absolute = /^(@|\\d{4}-)/.test(value);
  args.splice(at, args[at] === "-d" ? 2 : 1, "-d", absolute ? value : process.env.FAKE_NOW + " " + value);
}
const r = require("node:child_process").spawnSync("/bin/date", args, { stdio: "inherit" });
process.exit(r.status ?? 1);
`;
/** Logs its arguments, one per line, to <name>.log. */
const logStub = (name: string) => `#!/bin/sh\nprintf '%s\\n' "$@" >> ${name}.log\n`;

/** Runs the workflow step that calls the collector, at a fixed time, with `node` and `gh` stubbed. */
function runRetroStep(now: string) {
  const { jobs } = parse(read(WORKFLOW)) as Workflow;
  const step = Object.values(jobs)
    .flatMap((job) => job.steps)
    .find((s) => s.run?.includes("scripts/retro-collect.mjs"));
  const dir = mkdtempSync(join(tmpdir(), "retro-step-"));
  try {
    const stubs = { date: DATE_STUB, node: logStub("node"), gh: logStub("gh") };
    for (const [name, text] of Object.entries(stubs))
      writeFileSync(join(dir, name), text, { mode: 0o755 });
    const r = spawnSync("bash", ["-e", "-c", step?.run ?? "exit 99"], {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...cleanEnv(),
        PATH: [dir, process.env.PATH].join(delimiter),
        TZ: "UTC",
        FAKE_NOW: now,
      },
    });
    expect(r.status, r.stderr).toBe(0);
    const args = (name: string) => readFileSync(join(dir, `${name}.log`), "utf8").split("\n");
    return { node: args("node"), gh: args("gh") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("retro-collect-week", () => {
  it.each([
    ["Monday", "2026-12-28 15:00:00 UTC"],
    ["Tuesday", "2026-12-29 00:05:00 UTC"],
    ["Sunday", "2027-01-03 23:59:00 UTC"],
  ])("AC-3: run on %s (%s), retro.yml collects and names the week of 2026-12-21", (_, now) => {
    const { node, gh } = runRetroStep(now);
    const value = (flag: string) => (node.includes(flag) ? node[node.indexOf(flag) + 1] : null);
    expect([value("--since"), value("--until")]).toEqual(["2026-12-21", "2026-12-27"]);
    expect(gh[gh.indexOf("--title") + 1]).toMatch(/^Retro: week of .*2026-12-21$/);
  });

  it("AC-3: the retro skill's step 1 runs the collector with both dates", () => {
    const steps = sectionText(read(SKILL), "Steps");
    const first = steps.slice(steps.search(/^1\. /m), steps.search(/^2\. /m));
    expect(first).toMatch(/`pnpm retro:collect [^`]*--since [^`]*--until [^`]*`/);
  });
});
