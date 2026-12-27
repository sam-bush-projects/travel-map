import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkHandoffs } from "../src/handoffs.js";
import { repoRoot } from "../src/repo.js";

const NOW = "Now: branch claude/fix-ci, nothing uncommitted, pnpm check passed; re-run CI.";

/** A handoff with `spec:` set to `spec` and the given `##` sections. */
function handoff(spec: string, sections: Record<string, string>): string {
  const body = Object.entries(sections)
    .map(([name, text]) => `## ${name}\n\n${text}\n`)
    .join("\n");
  return `---\nspec: ${spec}\n---\n\n# demo: handoff\n\n${body}`;
}

describe("usage-handoff", () => {
  const tmpDirs: string[] = [];
  afterEach(() => {
    for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** A temp root with an approved docs/specs/demo.md and `handoffs` (file name → text). */
  function root(handoffs: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), "usage-handoffs-"));
    tmpDirs.push(dir);
    const files = { "docs/specs/demo.md": "---\nstatus: approved\n---\n\n# demo\n" };
    const all = Object.entries(handoffs).map(([name, text]) => [`docs/handoffs/${name}`, text]);
    for (const [path, text] of [...Object.entries(files), ...all] as Array<[string, string]>) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    return dir;
  }

  const needsNow = (file: string) =>
    `handoffs: docs/handoffs/${file}: spec: none needs a Now: line in Next session`;

  it("AC-5: a spec: none handoff needs only a Next session section with a Now: line", () => {
    const dir = root({
      "ci-fix.md": handoff("none", { "Next session": NOW }),
      "retro.md": handoff("none", {
        "Next session": `Start line: \`Finish the retro\`.\n\n${NOW}\n\nLessons: none.`,
      }),
    });
    expect(checkHandoffs(dir)).toEqual([]);
  });

  it("AC-5: a spec: none handoff without a filled Now: line in Next session fails with one error", () => {
    const cases: Array<[string, Record<string, string>]> = [
      ["no Now: line", { "Next session": "Start line: `Fix CI`." }],
      ["no Next session section", { Plan: "Fix CI." }],
      ["a Now: line in another section only", { Plan: NOW, "Next session": "Fix CI." }],
      ["an empty Now: line", { "Next session": "Now:" }],
      [
        "an empty Now: line with text below",
        { "Next session": "Now:   \n\nStart line: `Fix CI`." },
      ],
    ];
    for (const [name, sections] of cases) {
      const dir = root({ "ci-fix.md": handoff("none", sections) });
      expect.soft(checkHandoffs(dir), name).toEqual([needsNow("ci-fix.md")]);
    }
  });

  it("AC-5: beside a spec: none handoff, handoffs with a real spec are checked as before", () => {
    const sliced = {
      Plan: "Reviewed 2026-12-26.",
      Slices: "| # | State | Branch | PR |\n| - | - | - | - |\n| 1 | in progress | | |",
      "Next session": "Build slice 1 of docs/specs/demo.md.",
    };
    const dir = root({
      "a-none.md": handoff("none", { "Next session": "Start line: `Fix CI`." }),
      // No Now: line, and still passes: only spec: none requires one.
      "b-good.md": handoff("docs/specs/demo.md", sliced),
      "c-no-plan.md": handoff("docs/specs/demo.md", {
        Slices: sliced.Slices,
        "Next session": NOW,
      }),
      "d-no-spec.md": handoff("docs/specs/missing.md", sliced),
    });
    expect(checkHandoffs(dir)).toEqual([
      needsNow("a-none.md"),
      'handoffs: docs/handoffs/c-no-plan.md: missing section "Plan"',
      "handoffs: docs/handoffs/d-no-spec.md: spec file docs/specs/missing.md does not exist",
    ]);
  });

  it("AC-9: a handoff of an implemented or superseded spec fails with that one error", () => {
    const sliced = {
      Plan: "Reviewed 2026-12-26.",
      Slices: "| # | State | Branch | PR |\n| - | - | - | - |\n| 1 | merged | b1 | |",
      "Next session": NOW,
    };
    const dir = root({
      "a-done.md": handoff("docs/specs/done.md", sliced),
      "b-old.md": handoff("docs/specs/old.md", sliced),
      // Broken in other ways too: deleting it is the only thing to do.
      "c-broken.md": handoff("docs/specs/done.md", { Slices: "| # | State |\n| - | - |" }),
      "d-open.md": handoff("docs/specs/demo.md", sliced),
      "e-draft.md": handoff("docs/specs/draft.md", sliced),
    });
    const specs = {
      "done.md": "implemented # draft | approved | implemented | superseded",
      "old.md": "superseded",
      "draft.md": "draft",
    };
    for (const [file, status] of Object.entries(specs)) {
      writeFileSync(join(dir, "docs/specs", file), `---\nstatus: ${status}\n---\n\n# x\n`);
    }
    const stale = (file: string, status: string) =>
      `handoffs: docs/handoffs/${file}: spec is ${status}; delete this handoff`;

    expect(checkHandoffs(dir)).toEqual([
      stale("a-done.md", "implemented"),
      stale("b-old.md", "superseded"),
      stale("c-broken.md", "implemented"),
    ]);
    expect(checkHandoffs(repoRoot), "the repo's own handoffs pass").toEqual([]);
  });
});
