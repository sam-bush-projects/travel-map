import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { sectionText } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

/** The checker under test. Loaded per test, so each test fails on its own. */
const load = async () => {
  const mod = (await import("../src/handoffs.js")) as Record<string, unknown>;
  const check = mod["checkHandoffs"];
  expect(typeof check, "src/handoffs.ts exports checkHandoffs()").toBe("function");
  return check as (root: string) => string[];
};

const read = (path: string) => {
  const full = join(repoRoot, path);
  return existsSync(full) ? readFileSync(full, "utf8") : "";
};

/** Writes `files` (repo-relative path → text) into a new temp root. */
function fakeRoot(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "handoffs-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const SPEC = "---\nstatus: approved\n---\n\n# demo\n";

/** A handoff for `spec`, with the sections in `omit` left out. */
function handoff(spec: string, omit: string[] = []): string {
  const sections: Record<string, string> = {
    Plan: "Approved 2026-12-17 by Sam.\n\nPlan text.",
    Slices: "| # | State | Branch | PR |\n| - | - | - | - |\n| 1 | in review | claude/demo | |",
    "Next session": "Build slice 2 of docs/specs/demo.md.",
  };
  const body = Object.entries(sections)
    .filter(([name]) => !omit.includes(name))
    .map(([name, text]) => `## ${name}\n\n${text}\n`)
    .join("\n");
  return `---\nspec: ${spec}\n---\n\n# demo: handoff\n\n${body}`;
}

/** A spec whose Slices table has the slice numbers in `numbers`. */
function slicedSpec(numbers: number[]): string {
  const rows = numbers.map((n) => `| ${n} | AC-${n} | Slice ${n}. | 10 |`).join("\n");
  return `${SPEC}\n## Slices\n\n| # | ACs | What ships | Est. core lines |\n| - | - | - | - |\n${rows}\n`;
}

/** A handoff for docs/specs/demo.md whose Slices table has `rows` as `[#, State, Branch]`. */
function handoffWithRows(rows: Array<[string, string, string]>): string {
  const table = rows.map(([n, state, branch]) => `| ${n} | ${state} | ${branch} | |`).join("\n");
  return handoff("docs/specs/demo.md").replace(
    /\| # \| State[\s\S]*?(?=\n\n## Next session)/,
    `| # | State | Branch | PR |\n| - | - | - | - |\n${table}`,
  );
}

/** The numbered steps of a `## Steps` section, in order: each runs up to the next `n.` line. */
function numberedSteps(steps: string): string[] {
  const result: string[] = [];
  for (const line of steps.split("\n")) {
    if (/^\d+\. /.test(line)) result.push("");
    if (result.length > 0) result[result.length - 1] += `${line}\n`;
  }
  return result;
}

describe("session-per-slice", () => {
  it("AC-1: the repo's handoffs pass, and a handoff naming a missing spec or lacking Next session fails", async () => {
    const checkHandoffs = await load();

    expect(
      existsSync(join(repoRoot, "docs/handoffs/_template.md")),
      "docs/handoffs/_template.md",
    ).toBe(true);
    expect(
      existsSync(join(repoRoot, "docs/handoffs/session-per-slice.md")),
      "docs/handoffs/session-per-slice.md",
    ).toBe(true);
    expect(checkHandoffs(repoRoot)).toEqual([]);

    const missingSpec = checkHandoffs(
      fakeRoot({
        "docs/specs/demo.md": SPEC,
        "docs/handoffs/demo.md": handoff("docs/specs/missing.md"),
      }),
    );
    expect(missingSpec).toHaveLength(1);
    expect(missingSpec[0]).toMatch(/^handoffs: docs\/handoffs\/[^:]+\.md: /);
    expect(missingSpec[0]).toContain("missing.md");

    const noNext = checkHandoffs(
      fakeRoot({
        "docs/specs/demo.md": SPEC,
        "docs/handoffs/demo.md": handoff("docs/specs/demo.md", ["Next session"]),
      }),
    );
    expect(noNext).toHaveLength(1);
    expect(noNext[0]).toMatch(/^handoffs: docs\/handoffs\/[^:]+\.md: /);
    expect(noNext[0]).toContain("Next session");

    const templateOnly = checkHandoffs(
      fakeRoot({
        "docs/specs/demo.md": SPEC,
        "docs/handoffs/_template.md": "# template with no frontmatter or sections\n",
        "docs/handoffs/demo.md": handoff("docs/specs/demo.md"),
      }),
    );
    expect(templateOnly).toEqual([]);
  });

  it("AC-2: implement-spec reads the plan from the handoff, builds one slice, writes Next session and ends", () => {
    const skill = read(".claude/skills/implement-spec/SKILL.md");
    expect(skill, "implement-spec SKILL.md exists").not.toBe("");
    const steps = sectionText(skill, "Steps");
    const never = sectionText(skill, "Never");

    expect(steps, "names the handoff path").toMatch(/docs\/handoffs\/<slug>\.md/);
    expect(steps, "reuses the plan with no new approval").toMatch(
      /(no|without)\s+(a\s+)?(new|second|fresh|another)\s+(plan\s+)?approval|(not|never)\s+(re-?approv|ask\w*\s+(for\s+)?(a\s+)?(new\s+)?approval)/i,
    );
    expect(steps, "one slice per session").toMatch(
      /(one|single|exactly one)\s+slice\s+(per|each|in a|in one)\s+session|session\s+(builds|does|takes)\s+(exactly\s+)?one\s+slice/i,
    );
    expect(steps, "writes Next session").toMatch(/`?Next session`?/);
    expect(steps, "sets the slice's handoff row to in review with its branch").toMatch(
      /\brow\b[^.\n]{0,40}`in review`[^.\n]{0,40}\bbranch\b/i,
    );
    expect(steps, "ends the session").toMatch(/\b(end|ends|stop|close)\b[^.\n]{0,40}\bsession\b/i);

    expect(never, "forbids a second slice in the same session").toMatch(
      /\b(second|another|next|more than one|two)\s+slices?\b[^.\n]*\b(same|this|one)\s+session\b|\bsession\b[^.\n]*\b(second|another|more than one|two)\s+slices?\b/i,
    );
  });

  it("AC-3: AGENTS.md has a Sessions section, and its Architecture map section names docs/handoffs/", () => {
    const agents = read("AGENTS.md");
    const sessions = sectionText(agents, "Sessions");
    expect(sessions.trim(), "AGENTS.md has a `## Sessions` section").not.toBe("");

    expect(sessions, "one session per task or slice").toMatch(
      /one\s+session\s+(per|for each)\s+(task|slice)/i,
    );
    expect(sessions, "ends at a handoff").toMatch(/handoff/i);
    expect(sessions, "no CI polling in a building session").toMatch(
      /(never|no|not|don't|do not)\b[^.\n]{0,60}\b(poll\w*|watch\w*|sleep\w*|wait\w*)\b[^.\n]{0,40}\bCI\b|\bCI\b[^.\n]{0,40}\b(never|not)\b[^.\n]{0,30}\b(poll|watch|wait)/i,
    );
    expect(sessions, "summarized-context rule").toMatch(
      /summari[sz]ed[^.\n]{0,80}\b(finish|write|end)|\b(finish|write|end)\b[^.\n]{0,80}summari[sz]ed/i,
    );

    expect(sectionText(agents, "Architecture map"), "Architecture map").toContain(
      "`docs/handoffs/`",
    );
  });

  it("AC-4: a handoff's slice table must match the spec's slices, use the four states, have one in progress at most, and name a branch for in review", async () => {
    const checkHandoffs = await load();
    const run = (rows: Array<[string, string, string]>) =>
      checkHandoffs(
        fakeRoot({
          "docs/specs/demo.md": slicedSpec([1, 2]),
          "docs/handoffs/demo.md": handoffWithRows(rows),
        }),
      );

    expect(
      run([
        ["1", "merged", "claude/a"],
        ["2", "in progress", ""],
      ]),
      "a valid table",
    ).toEqual([]);

    const cases: Array<[string, Array<[string, string, string]>, RegExp]> = [
      [
        "slice numbers differ from the spec",
        [
          ["1", "merged", "claude/a"],
          ["3", "not started", ""],
        ],
        /slice numbers?/i,
      ],
      [
        "a state that is not one of the four",
        [
          ["1", "done", "claude/a"],
          ["2", "not started", ""],
        ],
        /done/,
      ],
      [
        "two rows in progress",
        [
          ["1", "in progress", "claude/a"],
          ["2", "in progress", "claude/b"],
        ],
        /in progress/,
      ],
      [
        "an in review row with no branch",
        [
          ["1", "in review", ""],
          ["2", "not started", ""],
        ],
        /branch/i,
      ],
      [
        "a merged row with no branch",
        [
          ["1", "merged", ""],
          ["2", "not started", ""],
        ],
        /branch/i,
      ],
    ];
    for (const [name, rows, problem] of cases) {
      const errors = run(rows);
      expect(errors, name).toHaveLength(1);
      expect(errors[0], name).toMatch(/^handoffs: docs\/handoffs\/demo\.md: /);
      expect(errors[0], name).toMatch(problem);
    }
  });

  it("AC-5: open-pr updates the handoff before the review and the commit, ends the session at hand-over with the PR link and CI state, and never watches CI", () => {
    const skill = read(".claude/skills/open-pr/SKILL.md");
    expect(skill, "open-pr SKILL.md exists").not.toBe("");
    const steps = numberedSteps(sectionText(skill, "Steps"));
    const never = sectionText(skill, "Never");

    const commit = steps.findIndex((s) => s.includes("git commit -F -"));
    expect(commit, "a step commits with git commit -F -").toBeGreaterThanOrEqual(0);
    const handoffStep = steps.findIndex(
      (s) => /docs\/handoffs\/<slug>\.md/.test(s) && /\brow\b/.test(s) && /\bbranch\b/.test(s),
    );
    expect(handoffStep, "a step updates the handoff row and branch").toBeGreaterThanOrEqual(0);
    expect(handoffStep, "the handoff step comes before the commit").toBeLessThan(commit);
    // A later edit changes the reviewed content, and `review-gate` then denies the push.
    const text = steps.join("\n");
    const review = text.indexOf("Run the `reviewer` subagent");
    expect(review, "a step runs the reviewer").toBeGreaterThan(-1);
    expect(text.indexOf("the slice's row to `in review`"), "the row is set").toBeGreaterThan(-1);
    expect(text.lastIndexOf("the slice's row to `in review`"), "before the review").toBeLessThan(
      review,
    );
    const fix = steps.find((s) => s.includes("note the round in the handoff")) ?? "";
    expect(fix.indexOf("note the round in the handoff"), "a fix round too").toBeGreaterThan(-1);
    expect(fix.indexOf("note the round in the handoff")).toBeLessThan(
      fix.indexOf("run a new review round"),
    );

    const handOver = steps.find(
      (s) =>
        /PR link/i.test(s) &&
        /CI state/i.test(s) &&
        /\b(end|ends|stop)\b[^.\n]{0,20}\bsession\b/i.test(s),
    );
    expect(
      handOver,
      "a hand-over step ends the session with the PR link and CI state",
    ).toBeDefined();

    for (const step of steps) {
      expect(step, "no step waits for CI to finish").not.toMatch(
        /\buntil\b[^.\n]{0,60}\b(queued|in progress|green|finished)\b/i,
      );
      expect(step, "no step offers to watch CI").not.toMatch(/\bwhether\b[^.\n]{0,30}\bwatch/i);
    }

    expect(never, "Never forbids polling or sleeping on CI").toMatch(
      /\bpoll\w*\b[^.\n]{0,40}\bsleep\w*|\bsleep\w*\b[^.\n]{0,40}\bpoll\w*/i,
    );
    expect(never, "Never names CI").toMatch(/\bCI\b/);

    const red = skill
      .split(/\n\s*\n/)
      .find(
        (p) =>
          /\b(red|fail\w*)\b[^.\n]{0,20}\bcheck/i.test(p) &&
          /\b(new|fresh)\s+session\b/i.test(p) &&
          /handoff/i.test(p),
      );
    expect(red, "a red check is a new session's task that reads the handoff").toBeDefined();
  });

  // main had Version 2.3 before this slice; AC-6 needs 2.4 or later.
  it("AC-6: the bootstrap prompt's rule 8 names one session per slice and the handoff, Layer 6 has the end-the-session lesson, and the version is 2.4 or later", () => {
    const prompt = read("docs/harness-bootstrap-prompt.md");
    expect(prompt, "prompt exists").not.toBe("");
    const lines = prompt.split("\n");
    const part = (startPrefix: string, endPrefix: string): string => {
      const start = lines.findIndex((l) => l.startsWith(startPrefix));
      if (start === -1) return "";
      const rest = lines.slice(start + 1);
      const end = rest.findIndex((l) => l.startsWith(endPrefix));
      return (end === -1 ? rest : rest.slice(0, end)).join("\n");
    };

    const section0 = part("## 0. ", "## 1. ");
    expect(section0, "section 0 found").not.toBe("");
    const rule8 = section0.split("\n").find((l) => /^8\. /.test(l)) ?? "";
    expect(rule8, "section 0 has a rule 8").not.toBe("");
    expect(rule8, "rule 8 names one session per slice").toMatch(
      /one\s+session\s+(per|for each)\s+(slice|task)/i,
    );
    expect(rule8, "rule 8 names the handoff file").toContain("docs/handoffs/");

    const layer = part("### Layer 6", "### Layer 7");
    expect(layer, "Layer 6 found").not.toBe("");
    const lessons = layer.slice(layer.indexOf("**Lessons:**"));
    expect(layer.indexOf("**Lessons:**"), "Layer 6 has a Lessons part").toBeGreaterThanOrEqual(0);
    expect(lessons, "a lesson ends the session after the PR is opened").toMatch(
      /\b(end|ends|ending)\b[^.\n]{0,60}\bsession\b[^.\n]{0,120}\bPR\b|\bPR\b[^.\n]{0,120}\b(end|ends|ending)\b[^.\n]{0,40}\bsession\b/i,
    );
    expect(lessons, "the lesson says not to watch CI in that session").toMatch(
      /\b(never|not|no|don't|do not)\b[^.\n]{0,60}\b(poll\w*|watch\w*|sleep\w*|wait\w*)\b[^.\n]{0,40}\bCI\b/i,
    );

    const line = lines.find((l) => /\bVersion \d/.test(l)) ?? "";
    expect(line, "a line names the prompt's version").not.toBe("");
    const m = line.match(/\bVersion (\d+)\.(\d+)/);
    expect(m, "version line has Version <major>.<minor>").not.toBeNull();
    const version = Number(m?.[1]) * 100 + Number(m?.[2]);
    expect(version, `${m?.[0]} is 2.4 or later`).toBeGreaterThanOrEqual(204);
  });
});
