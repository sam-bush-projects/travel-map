import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

const FETCH = "git fetch origin main";
const MERGE = "git merge --no-edit origin/main";

/** The numbered steps of a `## Steps` section, keyed by number: each runs up to the next `n.` line. */
function numberedSteps(steps: string): Map<number, string> {
  const result = new Map<number, string>();
  let current: number | undefined;
  for (const line of steps.split("\n")) {
    const m = /^(\d+)\. /.exec(line);
    if (m) {
      current = Number(m[1]);
      result.set(current, "");
    }
    if (current !== undefined) result.set(current, `${result.get(current)}${line}\n`);
  }
  return result;
}

describe("merge-main-before-push", () => {
  it("AC-4: open-pr fetches and merges origin/main in step 7 before the push and in step 11, aborts on a conflict it cannot resolve, and stops on one", () => {
    const skill = read(".claude/skills/open-pr/SKILL.md");
    const stepsText = sectionText(skill, "Steps");
    const steps = numberedSteps(stepsText);

    const PUSH = "git push origin <branch>";
    const step7 = steps.get(7) ?? "";
    expect(step7, "step 7 is the push step (contains `git push origin <branch>`)").toContain(PUSH);
    expect(step7, "step 7").toContain(FETCH);
    expect(step7, "step 7").toContain(MERGE);
    expect(step7.indexOf(FETCH), "step 7: fetch before push").toBeLessThan(step7.indexOf(PUSH));
    expect(step7.indexOf(MERGE), "step 7: merge before push").toBeLessThan(step7.indexOf(PUSH));

    const step11 = steps.get(11) ?? "";
    expect(step11, "step 11").toContain(FETCH);
    expect(step11, "step 11").toContain(MERGE);

    const conflictRule = stepsText.split("\n").find((l) => /^\s*- Conflicts:/.test(l));
    expect(conflictRule, "a step bullet that starts `Conflicts:`").toBeDefined();
    expect(conflictRule, "the `Conflicts:` bullet").toContain("git merge --abort");

    const stop = sectionText(skill, "Stop and report if");
    const bullets = stop.split("\n").filter((l) => l.startsWith("- "));
    expect(
      bullets.some((b) => /conflict/i.test(b)),
      "a Stop and report if bullet for a merge conflict",
    ).toBe(true);
  });

  it("AC-4: AGENTS.md says review-gate denies a branch behind origin/main, and Known gaps in .claude/rules/hooks.md name the stale local ref", () => {
    const agents = read("AGENTS.md");
    const row = tableUnder(agents, "Hooks").find((r) => r.Hook === "`review-gate`");
    expect(row, "a `review-gate` row in the Hooks table").toBeDefined();
    expect(row!.Does).toMatch(/behind `origin\/main`/);

    const rules = read(".claude/rules/hooks.md");
    const start = rules.indexOf("- Known gaps (review-gate");
    expect(
      start,
      "a `- Known gaps (review-gate…` bullet in .claude/rules/hooks.md",
    ).toBeGreaterThan(-1);
    const rest = rules.slice(start + 1);
    const next = rest.search(/\n- /);
    const gaps = next === -1 ? rest : rest.slice(0, next);
    expect(gaps).toMatch(/stale/i);
    expect(gaps).toContain("origin/main");
  });
});
