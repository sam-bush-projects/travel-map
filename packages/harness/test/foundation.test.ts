import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { headings, parseFrontmatter, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";
import { checkSpecIndex } from "../src/specs.js";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

const AGENTS_SECTIONS = [
  "Product",
  "Status",
  "Commands",
  "Architecture map",
  "Dependency rules",
  "Conventions",
  "Definition of done",
  "Boundaries",
  "Limits",
  "Subagents",
  "Skills",
  "Hooks",
  "Connected tools",
  "Pull requests",
  "Guardrails",
  "Learning loop",
];

const TEMPLATE_SECTIONS = [
  "Problem",
  "Scope",
  "Behaviour",
  "Acceptance criteria",
  "Open questions",
  "Decisions",
  "Dependencies",
];

describe("harness-foundation", () => {
  const tmpDirs: string[] = [];
  afterEach(() => {
    for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** A specs dir with one index row per entry in `index` and one file per entry in `files`. */
  function fakeSpecsDir(
    files: Record<string, string>,
    index: Array<[slug: string, status: string]>,
  ): string {
    const dir = mkdtempSync(join(tmpdir(), "specs-"));
    tmpDirs.push(dir);
    mkdirSync(dir, { recursive: true });
    const rows = index.map(
      ([slug, status]) => `| [${slug}](${slug}.md) | harness | root | ${status} |`,
    );
    writeFileSync(
      join(dir, "README.md"),
      [
        "# Specs",
        "",
        "## Index",
        "",
        "| Spec | Phase | Packages | Status |",
        "| --- | --- | --- | --- |",
        ...rows,
        "",
      ].join("\n"),
    );
    writeFileSync(join(dir, "_template.md"), "---\nstatus: draft\n---\n");
    for (const [slug, status] of Object.entries(files)) {
      writeFileSync(
        join(dir, `${slug}.md`),
        `---\nstatus: ${status}\nphase: harness\npackages: [root]\n---\n# ${slug}\n`,
      );
    }
    return dir;
  }

  it("AC-1: AGENTS.md has every required section as a ## heading", () => {
    const found = headings(read("AGENTS.md"), 2);
    const missing = AGENTS_SECTIONS.filter((s) => !found.includes(s));
    expect(missing).toEqual([]);
  });

  it("AC-2: CLAUDE.md is exactly the @AGENTS.md import", () => {
    expect(read("CLAUDE.md")).toBe("@AGENTS.md\n");
  });

  it("AC-3: the spec template has the required frontmatter keys and sections", () => {
    const text = read("docs/specs/_template.md");
    const { data, body } = parseFrontmatter(text);
    expect(Object.keys(data)).toEqual(expect.arrayContaining(["status", "phase", "packages"]));
    const found = headings(body, 2);
    expect(TEMPLATE_SECTIONS.filter((s) => !found.includes(s))).toEqual([]);
  });

  it("AC-4: a spec missing from the index is reported by file name", () => {
    const dir = fakeSpecsDir({ listed: "approved", unlisted: "draft" }, [["listed", "approved"]]);
    const errors = checkSpecIndex(dir);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("unlisted.md");
  });

  it("AC-5: a spec whose index status differs from its frontmatter is reported by name", () => {
    const dir = fakeSpecsDir({ drifted: "implemented" }, [
      ["drifted", "approved (AC-9 pending after merge)"],
    ]);
    const errors = checkSpecIndex(dir);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("drifted");
    expect(errors[0]).toContain("implemented");
  });

  it("AC-6: a spec with an unknown status is reported by name", () => {
    const dir = fakeSpecsDir({ odd: "done" }, [["odd", "done"]]);
    const errors = checkSpecIndex(dir);
    expect(errors.some((e) => e.includes("odd") && e.includes("done"))).toBe(true);
  });

  it("AC-4/5/6: the real specs index has no errors", () => {
    expect(checkSpecIndex(join(repoRoot, "docs/specs"))).toEqual([]);
  });

  it("AC-7: every Limits row in AGENTS.md has a value and a set-in location", () => {
    const rows = tableUnder(read("AGENTS.md"), "Limits");
    expect(rows.length).toBeGreaterThan(0);
    const incomplete = rows.filter((r) => !r.Value?.trim() || !r["Set in"]?.trim());
    expect(incomplete).toEqual([]);
  });
});
