import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

/** The checker under test. Loaded per test; a variable path, so typecheck passes without it. */
const load = async () => {
  const path: string = "../src/models.js";
  const mod = (await import(path)) as Record<string, unknown>;
  return mod["checkModels"] as (root: string) => string[];
};

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

/** Writes `files` (repo-relative path → text) into a new temp root. */
function fakeRoot(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "models-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

/** A models.md with one Agents row per `[runs, model, effort]`. */
const modelsMd = (rows: Array<[string, string, string]>, checked = "Checked: 2026-12-23") =>
  [
    "# Models",
    checked,
    "## Agents",
    "| Runs | Model | Effort | Why |\n| --- | --- | --- | --- |\n" +
      rows.map(([r, m, e]) => `| \`${r}\` | ${m} | ${e} | because |`).join("\n"),
    "",
  ].join("\n\n");

const agent = (name: string, model: string, effort?: string) =>
  `---\nname: ${name}\ndescription: A demo.\ntools: Read\nmodel: ${model}\n${effort ? `effort: ${effort}\n` : ""}maxTurns: 10\n---\n\n# ${name}\n`;

const workflow = (args: string) =>
  `name: demo\non: [push]\njobs:\n  demo:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: anthropics/claude-code-action@v1\n        with:\n          claude_args: >-\n            --max-turns 5\n            ${args}\n`;

describe("model-selection", () => {
  it("AC-1: the real repo passes, and docs/models.md has Checked:, both tables and the required rows", async () => {
    const checkModels = await load();
    expect(checkModels(repoRoot)).toEqual([]);

    const doc = read("docs/models.md");
    expect(doc).toMatch(/^Checked: \d{4}-\d{2}-\d{2}$/m);
    expect(tableUnder(doc, "Sessions").length, "a Sessions table").toBeGreaterThan(0);
    const rows = new Map(tableUnder(doc, "Agents").map((r) => [r["Runs"]?.replaceAll("`", ""), r]));
    for (const [runs, Model, Effort] of [
      ["planner", "opus", "medium"],
      ["test-writer", "sonnet", "medium"],
      ["implementer", "sonnet", "medium"],
      ["reviewer", "opus", "high"],
      [".github/workflows/ai-review.yml", "opus", "high"],
    ]) {
      expect(rows.get(runs), `row for ${runs}`).toMatchObject({ Model, Effort });
    }
  });

  it("AC-2: every drift in a copy is reported, naming the file or row", async () => {
    const checkModels = await load();
    const rows: Array<[string, string, string]> = [
      ["planner", "claude-opus-5-6", "medium"],
      ["test-writer", "sonnet", "hihg"],
      ["implementer", "sonnet", "medium"],
      ["reviewer", "opus", "high"],
      ["ghost", "opus", "high"],
    ];
    const root = fakeRoot({
      "docs/models.md": modelsMd(rows, ""),
      ".claude/agents/planner.md": agent("planner", "opus", "medium"),
      ".claude/agents/test-writer.md": agent("test-writer", "sonnet", "medium"),
      ".claude/agents/implementer.md": agent("implementer", "opus", "medium"),
      ".claude/agents/reviewer.md": agent("reviewer", "opus"),
      ".claude/agents/scout.md": agent("scout", "haiku", "low"),
    });

    expect([...checkModels(root)].sort()).toEqual(
      [
        "docs/models.md: no Checked: YYYY-MM-DD line",
        'docs/models.md: planner: model "claude-opus-5-6" is not opus, sonnet or haiku',
        'docs/models.md: test-writer: effort "hihg" is not low, medium, high, xhigh or max',
        "docs/models.md: ghost: file not found",
        'implementer.md: model "opus" differs from docs/models.md ("sonnet")',
        'reviewer.md: effort "none" differs from docs/models.md ("high")',
        "scout.md: no row in docs/models.md",
      ].sort(),
    );
  });

  it("AC-3: a claude-code-action workflow must match its row; a matching one passes", async () => {
    const checkModels = await load();
    const path = ".github/workflows/demo.yml";
    const row = modelsMd([[path, "opus", "high"]]);
    const check = (args: string, doc = row) =>
      checkModels(fakeRoot({ "docs/models.md": doc, [path]: workflow(args) }));
    const differs = (field: string, found: string, expected: string) =>
      `${path}: ${field} "${found}" differs from docs/models.md ("${expected}")`;

    expect(check("--effort high")).toEqual([differs("model", "none", "opus")]);
    expect(check("--model sonnet --effort high")).toEqual([differs("model", "sonnet", "opus")]);
    expect(check("--model opus --effort low")).toEqual([differs("effort", "low", "high")]);
    expect(check("--model opus --effort high", modelsMd([]))).toEqual([
      `${path}: no row in docs/models.md`,
    ]);
    expect(check("--model opus --effort high")).toEqual([]);
  });

  it("AC-4: AGENTS.md Subagents links docs/models.md, and both older specs have a dated note", () => {
    expect.soft(sectionText(read("AGENTS.md"), "Subagents")).toContain("docs/models.md");
    for (const spec of ["subagents", "pr-loop"]) {
      const notes = read(`docs/specs/${spec}.md`)
        .split("\n")
        .filter((l) => /\b\d{4}-\d{2}-\d{2}\b/.test(l) && l.includes("model-selection"));
      expect.soft(notes, `${spec}.md has a dated note naming model-selection`).not.toEqual([]);
    }
  });
});
