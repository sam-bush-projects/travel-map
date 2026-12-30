import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { headings, parseFrontmatter, sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

/** The checker under test. Loaded per test, so each test fails on its own. */
const load = () => import("../src/skills.js");

const skillsDir = join(repoRoot, ".claude/skills");
const agentsMd = readFileSync(join(repoRoot, "AGENTS.md"), "utf8");
const NAMES = [
  "write-spec",
  "implement-spec",
  "add-package",
  "open-pr",
  "retro",
  "port-template",
  "grill-me",
  "resume",
] as const;
const SECTIONS = ["Read first", "Steps", "Never", "Stop and report if", "Report"];

/** A skill's SKILL.md text, or "" when the file does not exist. */
function skill(name: string): string {
  const path = join(skillsDir, name, "SKILL.md");
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

/** A valid SKILL.md for `name`, with optional overrides. */
function skillFile(
  name: string,
  opts: { frontmatterName?: string; skipSection?: string; body?: string } = {},
): string {
  const sections = SECTIONS.filter((s) => s !== opts.skipSection)
    .map((s) => `## ${s}\n\n- something\n`)
    .join("\n");
  const body = opts.body ? `${opts.body}\n\n` : "";
  return `---\nname: ${opts.frontmatterName ?? name}\ndescription: Use when testing ${name}.\n---\n\n# ${name}\n\n${body}${sections}`;
}

describe("skills", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** A temp root with `docs/real.md`, and a skills dir inside it. */
  function fakeRoot(skills: Record<string, string>): { root: string; dir: string } {
    const root = mkdtempSync(join(tmpdir(), "skills-"));
    dirs.push(root);
    mkdirSync(join(root, "docs"));
    writeFileSync(join(root, "docs/real.md"), "# real\n");
    const dir = join(root, "skills");
    for (const [name, text] of Object.entries(skills)) {
      mkdirSync(join(dir, name), { recursive: true });
      writeFileSync(join(dir, name, "SKILL.md"), text);
    }
    return { root, dir };
  }

  it('AC-1: exactly the eight skills exist, each with name equal to its directory and a "Use when" description', async () => {
    for (const name of NAMES) {
      const text = skill(name);
      expect(text, `.claude/skills/${name}/SKILL.md exists`).not.toBe("");
      const { data } = parseFrontmatter(text);
      expect(data.name, `${name} frontmatter name`).toBe(name);
      expect(String(data.description ?? ""), `${name} description`).toContain("Use when");
    }
    const { checkSkills } = await load();
    const errors = checkSkills(skillsDir, repoRoot).filter((e) =>
      /missing|unexpected|name|description/.test(e),
    );
    expect(errors).toEqual([]);

    // An extra skill directory and a skill directory with no SKILL.md are
    // each reported, by directory name.
    const { root, dir } = fakeRoot({
      "write-spec": skillFile("write-spec"),
      "implement-spec": skillFile("implement-spec"),
      "add-package": skillFile("add-package"),
      "open-pr": skillFile("open-pr"),
      retro: skillFile("retro"),
      "extra-skill": skillFile("extra-skill"),
    });
    rmSync(join(dir, "open-pr", "SKILL.md"));
    const fakeErrors = checkSkills(dir, root);
    expect(
      fakeErrors.some((e) => e.startsWith("extra-skill") && e.includes("unexpected")),
      "extra skill directory reported as unexpected",
    ).toBe(true);
    expect(
      fakeErrors.some((e) => e.startsWith("open-pr") && e.includes("missing SKILL.md")),
      "skill directory without SKILL.md reported",
    ).toBe(true);
  });

  it("AC-2: every SKILL.md has the five required sections", async () => {
    const { checkSkills, SKILL_SECTIONS } = await load();
    expect(SKILL_SECTIONS).toEqual(SECTIONS);
    expect(checkSkills(skillsDir, repoRoot).filter((e) => e.includes("missing section"))).toEqual(
      [],
    );
  });

  it("AC-3: every backticked repo path in a skill exists", async () => {
    const { checkSkills } = await load();
    expect(checkSkills(skillsDir, repoRoot).filter((e) => e.includes("missing file"))).toEqual([]);
    expect(checkSkills(skillsDir, repoRoot)).toEqual([]);

    // Path rules, against a temp root: fenced code, placeholders, globs and
    // non-paths are skipped; anchors, `:line` and a trailing `/` are stripped.
    const ok = [
      "Read `docs/real.md`, `docs/real.md#intro`, `docs/real.md:3` and `docs/`.",
      "Placeholders `packages/<name>/x.ts` and `packages/*/y.ts` are skipped.",
      "Words like `pnpm check` and `planner` are not paths.",
      "```sh\ncat docs/fenced-missing.md `docs/fenced-missing.md`\n```",
    ].join("\n\n");
    const good = fakeRoot({
      "write-spec": skillFile("write-spec", { body: ok }),
      "implement-spec": skillFile("implement-spec"),
      "add-package": skillFile("add-package"),
      "open-pr": skillFile("open-pr"),
      retro: skillFile("retro"),
      "port-template": skillFile("port-template"),
      "grill-me": skillFile("grill-me"),
      resume: skillFile("resume"),
    });
    expect(checkSkills(good.dir, good.root)).toEqual([]);

    const bad = fakeRoot({
      "write-spec": skillFile("write-spec", { body: "See `docs/gone.md` and `scripts/gone.mjs`." }),
      "implement-spec": skillFile("implement-spec"),
      "add-package": skillFile("add-package"),
      "open-pr": skillFile("open-pr"),
      retro: skillFile("retro"),
    });
    const errors = checkSkills(bad.dir, bad.root);
    expect(errors.some((e) => e.startsWith("write-spec") && e.includes("docs/gone.md"))).toBe(true);
    expect(errors.some((e) => e.startsWith("write-spec") && e.includes("scripts/gone.mjs"))).toBe(
      true,
    );
  });

  it("AC-4: the checker reports a name mismatch, a missing section and a missing file, by skill", async () => {
    const { checkSkills } = await load();
    const { root, dir } = fakeRoot({
      "write-spec": skillFile("write-spec", { frontmatterName: "write-specs" }),
      "implement-spec": skillFile("implement-spec", { skipSection: "Never" }),
      "add-package": skillFile("add-package", { body: "Read `docs/does-not-exist.md`." }),
      "open-pr": skillFile("open-pr", { body: "Read `docs/real.md`." }),
      retro: skillFile("retro"),
    });

    const errors = checkSkills(dir, root);
    expect(errors.some((e) => e.startsWith("write-spec") && e.includes("name"))).toBe(true);
    expect(errors.some((e) => e.startsWith("implement-spec") && e.includes("Never"))).toBe(true);
    expect(
      errors.some((e) => e.startsWith("add-package") && e.includes("docs/does-not-exist.md")),
    ).toBe(true);
    expect(errors.filter((e) => e.startsWith("open-pr"))).toEqual([]);
  });

  it("AC-5: open-pr forbids merge/approve/auto-merge/force-push/push to main, caps CI fix rounds at 2, commits with git commit -F - and checks the commit; Limits row agrees", () => {
    const openPr = skill("open-pr");
    const never = sectionText(openPr, "Never").toLowerCase();
    for (const word of ["merg", "approv", "auto-merge", "force-push", "push to `main`"]) {
      expect(never, `open-pr Never mentions ${word}`).toContain(word);
    }

    const steps = sectionText(openPr, "Steps");
    const commit = steps.indexOf("git commit -F -");
    expect(commit, "Steps commit with git commit -F -").toBeGreaterThanOrEqual(0);
    expect(steps.indexOf("git show", commit), "Steps check the commit after it").toBeGreaterThan(
      commit,
    );
    expect(steps).toMatch(/\b2\b[^\n]*CI fix round|CI fix rounds?[^\n]*\b2\b/i);

    const row = tableUnder(agentsMd, "Limits").find((r) => r.Limit?.includes("CI fix rounds"));
    expect(row, "Limits has a CI fix rounds row").toBeDefined();
    expect(row?.Value).toBe("2");
    expect(row?.["Set in"]).toContain(".claude/skills/open-pr/SKILL.md");
  });

  it("AC-6: open-pr and write-spec require exact commands for human-only steps; open-pr lists human setup under Risks", () => {
    for (const name of ["open-pr", "write-spec"]) {
      const lines = skill(name)
        .split("\n")
        .filter((l) => l.toLowerCase().includes("exact commands"));
      expect(lines.length, `${name} asks for exact commands`).toBeGreaterThan(0);
      expect(
        lines.some((l) => l.toLowerCase().includes("human")),
        `${name} ties exact commands to human-only steps`,
      ).toBe(true);
    }
    // The PR body template's `## Risks` heading (indented inside a list item)
    // runs to the next `## ` heading; human setup must sit inside it.
    const risks = /^[ \t]*## Risks[ \t]*\n([\s\S]*?)(?=^[ \t]*## )/m.exec(skill("open-pr"));
    expect(risks, "open-pr has a ## Risks heading followed by another ## heading").not.toBeNull();
    expect(risks?.[1]?.toLowerCase() ?? "", "human setup is listed under Risks").toContain(
      "human setup",
    );
  });

  it("AC-7: implement-spec Steps run planner, test-writer, implementer, reviewer in order, reviewer gets only spec path and base ref, review rounds capped at 2", () => {
    const steps = sectionText(skill("implement-spec"), "Steps");
    const agents = ["planner", "test-writer", "implementer", "reviewer"];
    const positions = agents.map((a) => steps.indexOf(`\`${a}\``));
    expect(
      positions.every((p) => p >= 0),
      "all four agents named",
    ).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(steps, "reviewer gets only the spec path and the base ref").toMatch(
      /only the spec path and the base ref/i,
    );
    expect(steps).toContain("2 review rounds");
  });

  it("AC-8: AGENTS.md Skills section names the eight skills", () => {
    const section = sectionText(agentsMd, "Skills");
    for (const name of NAMES) {
      expect(section, `Skills section names ${name}`).toContain(`\`${name}\``);
    }
  });
});

describe("template-sync", () => {
  it('AC-6: port-template has the five sections and "Use when", and its Steps name the ledger, Closes #, Template: and one template PR per port PR', async () => {
    const text = skill("port-template");
    expect(text, ".claude/skills/port-template/SKILL.md exists").not.toBe("");
    const { data, body } = parseFrontmatter(text);
    expect(data.name).toBe("port-template");
    expect(String(data.description ?? "")).toContain("Use when");
    expect(headings(body, 2)).toEqual(expect.arrayContaining(SECTIONS));
    const steps = sectionText(text, "Steps");
    for (const needle of ["`docs/template-sync.md`", "Closes #", "Template:"]) {
      expect(steps, `Steps name ${needle}`).toContain(needle);
    }
    expect(steps).toMatch(/one template PR per port PR/i);
    const { checkSkills } = await load();
    expect(checkSkills(skillsDir, repoRoot).filter((e) => e.startsWith("port-template"))).toEqual(
      [],
    );
  });

  it("AC-6: checkSkills accepts the absent ledger `docs/template-sync.md` and still reports other missing paths", async () => {
    const { checkSkills } = await load();
    const root = mkdtempSync(join(tmpdir(), "skills-"));
    try {
      const dir = join(root, "skills");
      mkdirSync(join(dir, "port-template"), { recursive: true });
      writeFileSync(
        join(dir, "port-template", "SKILL.md"),
        skillFile("port-template", { body: "Read `docs/template-sync.md` and `docs/gone.md`." }),
      );
      const errors = checkSkills(dir, root).filter(
        (e) => e.startsWith("port-template") && e.includes("missing file"),
      );
      expect(errors).toEqual(["port-template: missing file `docs/gone.md`"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("agent-commits", () => {
  it('AC-4: open-pr step 5 commits local sessions with --author "Claude <noreply@anthropic.com>" and names no Co-Authored-By trailer', () => {
    const steps = sectionText(skill("open-pr"), "Steps");
    const start = steps.indexOf("5. ");
    const end = steps.indexOf("6. ", start);
    expect(start, "Steps has a step 5").toBeGreaterThanOrEqual(0);
    expect(end, "Steps has a step 6 after it").toBeGreaterThan(start);
    const step5 = steps.slice(start, end);
    expect(step5).toContain('--author "Claude <noreply@anthropic.com>"');
    expect(step5).not.toContain("Co-Authored-By");
  });
});

describe("grill-me", () => {
  it("AC-1: grill-me is a required skill and has a row in the AGENTS.md Skills table", async () => {
    const { checkSkills, SKILL_NAMES } = await load();
    expect(SKILL_NAMES).toContain("grill-me");
    expect(checkSkills(skillsDir, repoRoot)).toEqual([]);

    const root = mkdtempSync(join(tmpdir(), "skills-"));
    try {
      const dir = join(root, "skills");
      for (const name of NAMES.filter((n) => n !== "grill-me")) {
        mkdirSync(join(dir, name), { recursive: true });
        writeFileSync(join(dir, name, "SKILL.md"), skillFile(name));
      }
      expect(checkSkills(dir, root)).toEqual([`grill-me: missing skill directory in ${dir}`]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }

    const rows = tableUnder(agentsMd, "Skills").map((r) => r.Skill);
    expect(rows, "AGENTS.md Skills table has a grill-me row").toContain("`grill-me`");
  });
});

describe("commit-conventions", () => {
  /** The text of open-pr's numbered step `n`, up to the next step. */
  function step(n: number): string {
    const steps = sectionText(skill("open-pr"), "Steps");
    const start = steps.search(new RegExp(`^${n}\\. `, "m"));
    const end = steps.search(new RegExp(`^${n + 1}\\. `, "m"));
    expect(start, `Steps has a step ${n}`).toBeGreaterThanOrEqual(0);
    expect(end, `Steps has a step ${n + 1} after it`).toBeGreaterThan(start);
    return steps.slice(start, end);
  }

  it("AC-4: open-pr steps 5 and 8 show `<type>(<scope>): <summary>` and no `<Imperative summary>`", () => {
    const format = "<type>(<scope>): <summary>";
    expect(step(5)).toContain(format);
    expect(step(5)).not.toContain("<Imperative summary");
    expect(step(8)).toContain(`title='${format}'`);
    expect(step(8)).not.toContain("<Imperative summary");
  });
});

describe("usage-handoff", () => {
  /** The text of a skill's numbered step `n`, up to the next step or the end of Steps. */
  function step(name: string, n: number): string {
    const steps = sectionText(skill(name), "Steps");
    const start = steps.search(new RegExp(`^${n}\\. `, "m"));
    expect(start, `${name} Steps has a step ${n}`).toBeGreaterThanOrEqual(0);
    const rest = steps.slice(start);
    const end = rest.search(new RegExp(`^${n + 1}\\. `, "m"));
    return end < 0 ? rest : rest.slice(0, end);
  }

  it('AC-10: resume is a required skill with the five sections and "Use when"', async () => {
    const text = skill("resume");
    expect(text, ".claude/skills/resume/SKILL.md exists").not.toBe("");
    const { data, body } = parseFrontmatter(text);
    expect(data.name).toBe("resume");
    expect(String(data.description ?? "")).toContain("Use when");
    expect(headings(body, 2)).toEqual(expect.arrayContaining(SECTIONS));
    const { checkSkills, SKILL_NAMES } = await load();
    expect(SKILL_NAMES).toContain("resume");
    expect(checkSkills(skillsDir, repoRoot).filter((e) => e.startsWith("resume"))).toEqual([]);
  });

  it("AC-10: resume Steps name pnpm handoffs, the Now: line and git branch -d", () => {
    const steps = sectionText(skill("resume"), "Steps");
    for (const needle of ["pnpm handoffs", "`Now:` line", "git branch -d"]) {
      expect(steps, `Steps name ${needle}`).toContain(needle);
    }
  });

  it("AC-10: resume Never forbids git branch -D, deleting remote branches and re-approving a plan", () => {
    const never = sectionText(skill("resume"), "Never");
    expect(never).toContain("git branch -D");
    expect(never).toMatch(/remote branch/i);
    expect(never).toMatch(/re-approv/i);
  });

  it("AC-10: the AGENTS.md Skills table lists resume and Commands lists pnpm handoffs", () => {
    const rows = tableUnder(agentsMd, "Skills").map((r) => r.Skill);
    expect(rows, "Skills table has a resume row").toContain("`resume`");
    expect(sectionText(agentsMd, "Commands")).toMatch(/^pnpm handoffs\b/m);
  });

  it("AC-10: implement-spec step 9 and open-pr step 2, which write Next session, name the Now: line", () => {
    for (const [name, n] of [
      ["implement-spec", 9],
      ["open-pr", 2],
    ] as const) {
      // The review part of the step may name the line too, so only the part before it counts.
      const [text = "", review] = step(name, n).split(
        /^\s*Then (?=review in session|run `reviewer`)/m,
      );
      expect(review, `${name} step ${n} updates the handoff, then reviews`).toBeDefined();
      expect(text, `${name} step ${n} writes Next session`).toContain("Next session");
      expect(text, `${name} step ${n} names the Now: line`).toContain("`Now:` line");
    }
  });

  /** A section's top-level and nested list items, each with its continuation lines, on one line. */
  function items(text: string): string[] {
    return text.split(/\n(?=\s*(?:-|\d+\.) )/).map((item) => item.replace(/\s+/g, " "));
  }

  it("AC-10: resume asks before it removes a worktree, and removes worktrees before branches", () => {
    const steps = sectionText(skill("resume"), "Steps");
    const item = items(steps).find((i) => i.includes("git worktree remove")) ?? "";
    const before = item.slice(0, item.indexOf("git worktree remove"));
    expect(before, `asks before git worktree remove: ${item}`).toMatch(/\bask\b|after a yes/i);
    expect(steps.indexOf("git worktree remove")).toBeLessThan(steps.indexOf("git branch -d"));

    const never = items(sectionText(skill("resume"), "Never"));
    expect(
      never.filter((i) => /worktree/i.test(i) && /\bask/i.test(i)),
      "a Never item forbids removing a worktree without asking",
    ).not.toEqual([]);
  });

  it("AC-10: resume gives the human the git branch -D command for a branch git refuses to delete", () => {
    const steps = items(sectionText(skill("resume"), "Steps"));
    const item = steps.find((i) => i.includes("git branch -D")) ?? "";
    expect(item, "Steps name git branch -D for a refused branch").toMatch(/refuse/i);
    expect(item, "the command is for the human").toMatch(/human/i);
  });
});
