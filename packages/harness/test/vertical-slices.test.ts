import { copyFileSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { headings, sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

/** The checker under test. Loaded per test, so each test fails on its own. */
const load = async () => {
  const mod = (await import("../src/specs.js")) as Record<string, unknown>;
  const check = mod["checkSpecSlices"];
  expect(typeof check, "src/specs.ts exports checkSpecSlices()").toBe("function");
  return {
    checkSpecSlices: check as (specsDir: string, agentsMd: string) => string[],
    LEGACY_UNSLICED: mod["LEGACY_UNSLICED"] as readonly string[] | undefined,
  };
};

const read = (path: string) => {
  const full = join(repoRoot, path);
  return existsSync(full) ? readFileSync(full, "utf8") : "";
};
const fixtures = join(repoRoot, "packages/harness/test/fixtures/slices");

/** A Limits table with the default budgets, as checkSpecSlices() reads it from AGENTS.md. */
const LIMITS_MD = `# AGENTS.md

## Limits

| Limit                         | Value | Set in                          |
| ----------------------------- | ----- | ------------------------------- |
| Core lines per slice          | 400   | \`packages/harness/src/specs.ts\` |
| Acceptance criteria per slice | 5     | \`packages/harness/src/specs.ts\` |
`;

/** Header cells of the first table under `## heading`. */
function tableHeader(markdown: string, heading: string): string[] {
  const header = sectionText(markdown, heading)
    .split("\n")
    .find((l) => l.trim().startsWith("|"));
  if (!header) return [];
  return header
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

/** Numbered items of a section (`1. …` with its continuation lines). */
function numberedItems(section: string): string[] {
  return section.split(/\n(?=\d+\.\s)/).filter((item) => /^\d+\.\s/.test(item.trim()));
}

/** Bullets of a section (`- …` with its continuation lines). */
function bullets(section: string): string[] {
  return section.split(/\n(?=- )/).filter((item) => item.trim().startsWith("- "));
}

/**
 * Text from the `## heading` line to the end of the file. For Report format sections,
 * whose code fence holds `## ` lines that would end sectionText().
 */
function textFrom(markdown: string, heading: string): string {
  const lines = markdown.split("\n");
  const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
  return start === -1 ? "" : lines.slice(start + 1).join("\n");
}

/** Header cells of the first table after the line `marker`. Empty if either is absent. */
function tableHeaderAfter(text: string, marker: string): string[] {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.trim() === marker);
  if (start === -1) return [];
  const header = lines.slice(start + 1).find((l) => l.trim().startsWith("|"));
  if (!header) return [];
  return header
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

/** checkGoldenSlice() from src/specs.ts. Loaded per test, so each test fails on its own. */
const loadGolden = async () => {
  const mod = (await import("../src/specs.js")) as Record<string, unknown>;
  const check = mod["checkGoldenSlice"];
  expect(typeof check, "src/specs.ts exports checkGoldenSlice()").toBe("function");
  return check as (root: string, agentsMd: string) => string[];
};
const goldenFixtures = join(repoRoot, "packages/harness/test/fixtures/golden-slice");

/** `- \`<path>\` — <role>` lines of the `## Golden slice` section. */
function goldenLines(agentsMd: string): Array<{ path: string; role: string }> {
  return sectionText(agentsMd, "Golden slice")
    .split("\n")
    .map((l) => /^- `([^`]+)` — (spec|domain|handler|test|doc)\b/.exec(l.trim()))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ path: m[1]!, role: m[2]! }));
}

const GOLDEN_CASES: Array<{ dir: string; wanted: string[] }> = [
  { dir: "missing-path", wanted: ["docs/walkthrough.md", "does not exist"] },
  { dir: "missing-domain", wanted: ["domain", "role"] },
  { dir: "no-skeleton", wanted: ["order-discounts.md", "Walking skeleton:"] },
];

const BAD_CASES: Array<{ dir: string; wanted: string[] }> = [
  { dir: "no-table", wanted: ["no-table.md", "no Slices table"] },
  { dir: "unsliced-ac", wanted: ["unsliced-ac.md", "AC-7", "in no slice"] },
  { dir: "duplicate-ac", wanted: ["duplicate-ac.md", "AC-5", "in more than one slice"] },
  { dir: "unknown-ac", wanted: ["unknown-ac.md", "slice 2", "unknown criterion AC-9"] },
  { dir: "too-many-acs", wanted: ["too-many-acs.md", "slice 1", "criteria (budget 5)"] },
  {
    dir: "too-many-lines",
    wanted: ["too-many-lines.md", "slice 2", "core lines (budget 400)"],
  },
  { dir: "no-skeleton", wanted: ["no-skeleton.md", "slice 1", "Walking skeleton:"] },
];

describe("vertical-slices", () => {
  it("AC-1: the template has a Slices table after Acceptance criteria, and the README has Slice rules", () => {
    const template = read("docs/specs/_template.md");
    const h2 = headings(template, 2);
    const ac = h2.indexOf("Acceptance criteria");
    const slices = h2.indexOf("Slices");
    expect(ac, "_template.md has ## Acceptance criteria").toBeGreaterThan(-1);
    expect(slices, "_template.md has ## Slices").toBeGreaterThan(-1);
    expect(slices, "## Slices comes after ## Acceptance criteria").toBeGreaterThan(ac);
    expect(tableHeader(template, "Slices"), "Slices table header").toEqual([
      "#",
      "ACs",
      "What ships",
      "Est. core lines",
    ]);

    const rules = sectionText(read("docs/specs/README.md"), "Slice rules");
    expect(rules, "docs/specs/README.md has ## Slice rules").not.toBe("");
    expect(rules.toLowerCase(), "Slice rules name the walking skeleton").toContain(
      "walking skeleton",
    );
    expect(rules, "Slice rules name the core-lines Limits row").toContain("Core lines per slice");
    expect(rules, "Slice rules name the criteria Limits row").toContain(
      "Acceptance criteria per slice",
    );
  });

  it("AC-2: the good fixture (one slice at exactly 5 criteria, one at exactly 400 lines, a struck-through criterion) gives no messages", async () => {
    const { checkSpecSlices } = await load();
    expect(checkSpecSlices(join(fixtures, "good"), LIMITS_MD)).toEqual([]);
  });

  for (const c of BAD_CASES) {
    it(`AC-2: the ${c.dir} fixture gives exactly one message containing ${c.wanted.join(", ")}`, async () => {
      const { checkSpecSlices } = await load();
      const problems = checkSpecSlices(join(fixtures, c.dir), LIMITS_MD);
      expect(problems, `${c.dir}: exactly one message`).toHaveLength(1);
      for (const text of c.wanted)
        expect(problems[0], `${c.dir}: message names "${text}"`).toContain(text);
    });
  }

  it("AC-2: a spec named in LEGACY_UNSLICED (legacy/hooks.md, no Slices table) gives no messages", async () => {
    const { checkSpecSlices, LEGACY_UNSLICED } = await load();
    expect(Array.isArray(LEGACY_UNSLICED), "src/specs.ts exports LEGACY_UNSLICED").toBe(true);
    expect(checkSpecSlices(join(fixtures, "legacy"), LIMITS_MD)).toEqual([]);
  });

  it("AC-3: the repo's docs/specs pass checkSpecSlices(), and vertical-slices is not in LEGACY_UNSLICED", async () => {
    const { checkSpecSlices, LEGACY_UNSLICED } = await load();
    expect(Array.isArray(LEGACY_UNSLICED), "src/specs.ts exports LEGACY_UNSLICED").toBe(true);
    expect(
      (LEGACY_UNSLICED ?? []).filter((name) => name.includes("vertical-slices")),
      "vertical-slices is checked, not exempt",
    ).toEqual([]);
    expect(checkSpecSlices(join(repoRoot, "docs/specs"), read("AGENTS.md"))).toEqual([]);
  });

  it("AC-4: AGENTS.md Limits has the slice budgets set in specs.ts, Conventions says One slice per PR, and a budget of 100 fails the good fixture", async () => {
    const agentsMd = read("AGENTS.md");
    const rows = tableUnder(agentsMd, "Limits");
    const row = (limit: string) => rows.find((r) => r["Limit"] === limit);
    for (const [limit, value] of [
      ["Core lines per slice", "400"],
      ["Acceptance criteria per slice", "5"],
    ] as const) {
      expect(row(limit), `AGENTS.md Limits has a "${limit}" row`).toBeDefined();
      expect(row(limit)?.["Value"], `${limit} value`).toBe(value);
      expect(row(limit)?.["Set in"], `${limit} Set in`).toContain("packages/harness/src/specs.ts");
    }
    expect(sectionText(agentsMd, "Conventions"), "Conventions").toContain("One slice per PR");
    expect(agentsMd, "the old convention is gone").not.toContain("One layer or feature per PR");

    const { checkSpecSlices } = await load();
    const lowered = agentsMd.replace(/(\|\s*Core lines per slice\s*\|\s*)400\b/, "$1100");
    expect(lowered, "the copy has the budget at 100").not.toBe(agentsMd);
    const problems = checkSpecSlices(join(fixtures, "good"), lowered);
    expect(problems.length, "the good fixture fails at a budget of 100").toBeGreaterThan(0);
    for (const p of problems) {
      expect(p).toContain("good.md");
      expect(p).toContain("core lines (budget 100)");
    }
  });

  it("AC-5: write-spec slices the criteria with a walking skeleton, shows the Slices table for approval, and stops on an over-budget slice", () => {
    const skill = read(".claude/skills/write-spec/SKILL.md");
    const steps = numberedItems(sectionText(skill, "Steps"));
    expect(steps.length, "write-spec has numbered Steps").toBeGreaterThan(0);

    const sliceStep = steps.find(
      (s) => /\bslices?\b/i.test(s) && /walking skeleton/i.test(s) && /criteri/i.test(s),
    );
    expect(
      sliceStep,
      "one step groups the criteria into slices, slice 1 a walking skeleton",
    ).toBeDefined();
    expect(sliceStep, "the slice step names slice 1").toMatch(/slice 1/i);

    const approval = steps.find((s) => s.includes("Ask the human to approve"));
    expect(approval, 'the approval step ("Ask the human to approve")').toBeDefined();
    expect(approval, "the approval request shows the Slices table").toContain("Slices table");

    const stops = bullets(sectionText(skill, "Stop and report if"));
    expect(
      stops.some((b) => /\bslice\b/i.test(b) && /budget/i.test(b)),
      "Stop and report if lists a slice over budget",
    ).toBe(true);
  });
  it("AC-6: the planner plans per slice in red, green, docs order; the test-writer and implementer take the slice; implement-spec loops, commits without asking and ends the session before the next slice", () => {
    const planner = read(".claude/agents/planner.md");
    const plannerSteps = numberedItems(sectionText(planner, "Steps"));
    expect(plannerSteps.length, "planner has numbered Steps").toBeGreaterThan(0);
    const ordered = plannerSteps.find((s) => {
      const lower = s.toLowerCase();
      const [red, green, docs] = ["red", "green", "docs"].map((w) =>
        lower.search(new RegExp(`\\b${w}\\b`)),
      );
      return /\bslices?\b/i.test(s) && red! >= 0 && green! > red! && docs! > green!;
    });
    expect(
      ordered,
      'one planner step plans files per slice, naming "red", "green", "docs" in that order',
    ).toBeDefined();
    expect(
      textFrom(planner, "Report format"),
      "planner Report format has a ### Slice heading",
    ).toMatch(/^### Slice\b/m);

    for (const agent of ["test-writer", "implementer"]) {
      const inputs = sectionText(read(`.claude/agents/${agent}.md`), "Inputs");
      expect(inputs, `${agent} has ## Inputs`).not.toBe("");
      expect(inputs, `${agent} Inputs name the slice`).toMatch(/\bslice\b/i);
    }

    const steps = numberedItems(
      sectionText(read(".claude/skills/implement-spec/SKILL.md"), "Steps"),
    );
    expect(steps.length, "implement-spec has numbered Steps").toBeGreaterThan(0);
    expect(
      steps.some((s) => /for each slice/i.test(s)),
      'an implement-spec step loops "for each slice"',
    ).toBe(true);
    expect(
      steps.some(
        (s) =>
          /\bslice\b/i.test(s) &&
          /\bcommit/i.test(s) &&
          /without asking|no separate ask/i.test(s) &&
          s.includes("`open-pr`"),
      ),
      "an implement-spec step commits the slice through `open-pr` without asking",
    ).toBe(true);
    expect(
      steps.some((s) => /\b(stop|end)\b/i.test(s) && /session/i.test(s) && /next slice/i.test(s)),
      "an implement-spec step ends the session before the next slice",
    ).toBe(true);
    expect(steps.join("\n"), "no step asks before a commit or a PR").not.toMatch(
      /ask the human whether to (commit|open|push)/i,
    );
  });

  it("AC-6: implement-spec still runs the four agents in order, gives the reviewer only the spec path and the base ref, and caps review at 2 rounds (skills AC-7)", () => {
    const steps = sectionText(read(".claude/skills/implement-spec/SKILL.md"), "Steps");
    const agents = ["planner", "test-writer", "implementer", "reviewer"];
    const positions = agents.map((a) => steps.indexOf(`\`${a}\``));
    expect(
      positions.every((p) => p >= 0),
      "all four agents named",
    ).toBe(true);
    expect(
      [...positions].sort((a, b) => a - b),
      "agents in order",
    ).toEqual(positions);
    expect(steps, "reviewer gets only the spec path and the base ref").toMatch(
      /only the spec path and the base ref/i,
    );
    expect(steps).toContain("2 review rounds");
  });

  it("AC-14: AGENTS.md keeps shared invariants in domain modules, the planner reports an Invariants table, and the reviewer flags a re-implemented invariant under Should fix", () => {
    const rules = bullets(sectionText(read("AGENTS.md"), "Dependency rules"));
    expect(
      rules.some(
        (b) =>
          /\binvariants?\b/i.test(b) &&
          /\bdomain\b/i.test(b) &&
          /\bhandlers?\b/i.test(b) &&
          /never re-implement/i.test(b),
      ),
      "a Dependency rule: invariants live in domain modules; handlers never re-implement them",
    ).toBe(true);

    const header = tableHeaderAfter(
      textFrom(read(".claude/agents/planner.md"), "Report format"),
      "### Invariants",
    );
    expect(header.length, "planner Report format has ### Invariants with a table").toBeGreaterThan(
      0,
    );
    for (const cell of ["Invariant", "Domain module", "Slices"])
      expect(header, `Invariants table has a ${cell} column`).toContain(cell);

    const reviewerSteps = numberedItems(sectionText(read(".claude/agents/reviewer.md"), "Steps"));
    expect(
      reviewerSteps.some(
        (s) => /invariant/i.test(s) && /handler/i.test(s) && s.includes("Should fix"),
      ),
      "a reviewer step flags an invariant re-implemented in a handler under Should fix",
    ).toBe(true);
  });
  it("AC-8: open-pr step 1 runs pnpm slice:size and stops to ask the human on exit 1", () => {
    const steps = numberedItems(sectionText(read(".claude/skills/open-pr/SKILL.md"), "Steps"));
    const step1 = steps[0] ?? "";
    expect(step1, "open-pr has a step 1").not.toBe("");
    expect(step1, "step 1 runs `pnpm slice:size`").toContain("pnpm slice:size");
    expect(step1, "step 1 names exit 1").toMatch(/exits? (with |code )?1\b/i);
    expect(step1, "step 1 stops on exit 1").toMatch(/\bstop/i);
    expect(step1, "step 1 asks the human").toMatch(/\bask\b[^.]*\bhuman\b/i);
  });

  it("AC-8: the PR template has a `Slice: <n> of <m>` line under its Spec section", () => {
    const spec = sectionText(read(".github/pull_request_template.md"), "Spec");
    expect(spec, "PR template has ## Spec").not.toBe("");
    expect(
      spec.split("\n").map((l) => l.trim()),
      "Spec section has the line `Slice: <n> of <m>`",
    ).toContain("Slice: <n> of <m>");
  });

  it("AC-8: package.json has slice:size and the AGENTS.md Commands block lists it", () => {
    const pkg = JSON.parse(read("package.json")) as { scripts?: Record<string, string> };
    expect(pkg.scripts?.["slice:size"], "package.json scripts.slice:size").toBe(
      "node scripts/slice-size.mjs",
    );
    const commands = sectionText(read("AGENTS.md"), "Commands");
    expect(
      commands.split("\n").some((l) => l.startsWith("pnpm slice:size")),
      "AGENTS.md Commands has a line starting `pnpm slice:size`",
    ).toBe(true);
  });

  it("AC-9: the reviewer finds the slice from the Slices table, reports slice-discipline problems under Should fix, and in CI measures with git diff --numstat", () => {
    const steps = numberedItems(sectionText(read(".claude/agents/reviewer.md"), "Steps"));
    expect(steps.length, "reviewer has numbered Steps").toBeGreaterThan(0);
    expect(
      steps.some((s) => s.includes("Slices table") && /\bslice\b/i.test(s)),
      "a reviewer step finds the slice the diff implements from the spec's Slices table",
    ).toBe(true);
    expect(
      steps.some(
        (s) =>
          s.includes("Should fix") &&
          /\boutside\b/i.test(s) &&
          /criteri/i.test(s) &&
          /second concern/i.test(s) &&
          /core lines/i.test(s) &&
          /budget/i.test(s),
      ),
      "a reviewer step reports changes outside the slice's criteria, a second concern, and core lines over budget, under Should fix",
    ).toBe(true);
    expect(
      steps.some((s) => /\bCI\b/.test(s) && s.includes("git diff --numstat")),
      "a reviewer step says in CI to measure with `git diff --numstat`",
    ).toBe(true);
  });

  /** Text of the prompt from the line starting `startPrefix` up to the next line starting `endPrefix`. */
  const promptPart = (startPrefix: string, endPrefix: string): string => {
    const lines = read("docs/harness-bootstrap-prompt.md").split("\n");
    const start = lines.findIndex((l) => l.startsWith(startPrefix));
    if (start === -1) return "";
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((l) => l.startsWith(endPrefix));
    return (end === -1 ? rest : rest.slice(0, end)).join("\n");
  };

  // slice-sizing AC-7 moved the prompt to 2.3 (slice-sizing Decisions, 2026-12-17): 2.2 or later passes.
  it("AC-11: the bootstrap prompt's version line says 2.2 or later", () => {
    const prompt = read("docs/harness-bootstrap-prompt.md");
    expect(prompt, "prompt exists").not.toBe("");
    const line = prompt.split("\n").find((l) => /\bVersion \d/.test(l)) ?? "";
    expect(line, "a line names the prompt's version").not.toBe("");
    const m = line.match(/\bVersion (\d+)\.(\d+)/);
    expect(m, "version line has Version <major>.<minor>").not.toBeNull();
    const version = Number(m?.[1]) * 100 + Number(m?.[2]);
    expect(version, `${m?.[0]} is 2.2 or later`).toBeGreaterThanOrEqual(202);
  });

  it("AC-11: section 0 says One slice per PR", () => {
    const section = promptPart("## 0. ", "## 1. ");
    expect(section, "section 0 found").not.toBe("");
    expect(section).toContain("One slice per PR");
  });

  it("AC-11: Layer 2's Build lists the Slices section and the walking skeleton", () => {
    const layer = promptPart("### Layer 2", "### Layer 3");
    const build = layer.slice(layer.indexOf("**Build:**"), layer.indexOf("**Lessons:**"));
    expect(layer, "Layer 2 found").not.toBe("");
    expect(build.length, "Layer 2 has a Build list").toBeGreaterThan(0);
    expect(build, "Build lists the Slices section").toMatch(/\bSlices\b/);
    expect(build, "Build names the walking skeleton").toMatch(/walking skeleton/i);
  });

  it("AC-11: section 2's workflow loops per slice", () => {
    const section = promptPart("## 2. ", "## 3. ");
    expect(section, "section 2 found").not.toBe("");
    expect(section, "workflow works one slice at a time").toMatch(/\bslice\b/i);
    expect(section, "workflow loops").toMatch(/\b(each|every|per) slice\b/i);
  });

  it("AC-11: section 3 lists the slice check", () => {
    const section = promptPart("## 3. ", "## 4. ");
    expect(section, "section 3 found").not.toBe("");
    expect(section, "Harness tests list the slice check").toMatch(/\bslice\b/i);
  });

  it("AC-11: docs/examples/sliced-feature-spec.md passes checkSpecSlices() and its slice 1 is a walking skeleton", async () => {
    const example = "docs/examples/sliced-feature-spec.md";
    expect(existsSync(join(repoRoot, example)), `${example} exists`).toBe(true);
    const dir = mkdtempSync(join(tmpdir(), "sliced-example-"));
    copyFileSync(join(repoRoot, example), join(dir, "sliced-feature-spec.md"));
    const { checkSpecSlices } = await load();
    expect(checkSpecSlices(dir, read("AGENTS.md"))).toEqual([]);

    const rows = tableUnder(read(example), "Slices");
    const first = rows.find((r) => r["#"] === "1");
    expect(first, "slice 1 row").toBeDefined();
    expect(first?.["What ships"], "slice 1 What ships").toMatch(/^Walking skeleton:/);
  });

  it("AC-13: the repo's AGENTS.md Golden slice section lists spec, domain, handler and test, and passes checkGoldenSlice()", async () => {
    const agentsMd = read("AGENTS.md");
    const lines = goldenLines(agentsMd);
    expect(
      lines.length,
      "AGENTS.md has ## Golden slice with `- `<path>` — <role>` lines",
    ).toBeGreaterThan(0);
    const roles = lines.map((l) => l.role);
    for (const role of ["spec", "domain", "handler", "test"])
      expect(roles, `Golden slice has a ${role} line`).toContain(role);

    const checkGoldenSlice = await loadGolden();
    expect(checkGoldenSlice(repoRoot, agentsMd)).toEqual([]);
  });

  for (const c of GOLDEN_CASES) {
    it(`AC-13: the golden-slice ${c.dir} fixture gives exactly one message containing ${c.wanted.join(", ")}`, async () => {
      const root = join(goldenFixtures, c.dir);
      const checkGoldenSlice = await loadGolden();
      const problems = checkGoldenSlice(root, readFileSync(join(root, "AGENTS.md"), "utf8"));
      expect(problems, `${c.dir}: exactly one message`).toHaveLength(1);
      expect(problems[0], `${c.dir}: message starts with "golden slice:"`).toMatch(
        /^golden slice:/,
      );
      for (const text of c.wanted)
        expect(problems[0], `${c.dir}: message names "${text}"`).toContain(text);
    });
  }

  it("AC-13: write-spec Read first and the planner Steps name the golden slice, and the planner copies its file structure", () => {
    const readFirst = sectionText(read(".claude/skills/write-spec/SKILL.md"), "Read first");
    expect(readFirst, "write-spec has ## Read first").not.toBe("");
    expect(readFirst, "write-spec Read first names the golden slice").toMatch(/golden slice/i);

    const steps = numberedItems(sectionText(read(".claude/agents/planner.md"), "Steps"));
    expect(steps.length, "planner has numbered Steps").toBeGreaterThan(0);
    expect(
      steps.some((s) => /golden slice/i.test(s)),
      "a planner step names the golden slice",
    ).toBe(true);
    expect(
      steps.some(
        (s) => /golden slice/i.test(s) && /\bstructure\b/i.test(s) && /\b(copy|copies)\b/i.test(s),
      ),
      "a planner step copies the golden slice's file structure",
    ).toBe(true);
  });

  it("AC-13: the golden-slice handler imports its rule from the domain file and has no copy of it", () => {
    const lines = goldenLines(read("AGENTS.md"));
    const domainPath = lines.find((l) => l.role === "domain")?.path;
    const handlerPath = lines.find((l) => l.role === "handler")?.path;
    expect(domainPath, "Golden slice has a domain line").toBeDefined();
    expect(handlerPath, "Golden slice has a handler line").toBeDefined();
    const domain = read(domainPath!);
    const handler = read(handlerPath!);
    expect(domain, `${domainPath} exists and is not empty`).not.toBe("");
    expect(handler, `${handlerPath} exists and is not empty`).not.toBe("");

    const exported = [
      ...domain.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let)\s+(\w+)/gm),
    ].map((m) => m[1]!);
    expect(exported.length, `${domainPath} exports its rule`).toBeGreaterThan(0);

    // The handler imports at least one exported name from a specifier that resolves to the domain file.
    const domainAbs = join(repoRoot, domainPath!).replace(/\.ts$/, "");
    const imported = [
      ...handler.matchAll(/^import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["']([^"']+)["']/gm),
    ]
      .filter((m) => {
        const target = join(repoRoot, dirname(handlerPath!), m[2]!).replace(/\.(js|ts)$/, "");
        return target === domainAbs;
      })
      .flatMap((m) => m[1]!.split(",").map((n) => n.trim().split(/\s+as\s+/)[0]!));
    expect(
      exported.some((name) => imported.includes(name)),
      `${handlerPath} imports one of ${exported.join(", ")} from ${domainPath}`,
    ).toBe(true);

    for (const name of exported) {
      expect(handler, `${handlerPath} declares no copy of the domain's ${name}`).not.toMatch(
        new RegExp(`\\b(?:function\\*?|const|let|var)\\s+${name}\\b`),
      );
    }

    // No line of the domain's rule appears in the handler (a pasted copy).
    const ruleLines = domain
      .split("\n")
      .map((l) => l.trim())
      .filter(
        (l) =>
          l.length >= 20 && !/^(import|export|\/\/|\/\*|\*)/.test(l) && !/^[{}()[\];,]+$/.test(l),
      );
    const handlerLines = new Set(handler.split("\n").map((l) => l.trim()));
    for (const line of ruleLines)
      expect(handlerLines.has(line), `${handlerPath} repeats the domain line "${line}"`).toBe(
        false,
      );
  });
});
