import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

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

const MERGE = "git merge --no-edit origin/main";
const PUSH = "git push origin <branch>";
const ORDER = [MERGE, "gh api", "refs/pull/<n>/head", "pnpm pr:conflicts"];

describe("cross-pr-conflicts", () => {
  it("AC-3: open-pr steps 7 and 11 merge main, list PRs with gh api, fetch refs/pull/<n>/head and run pnpm pr:conflicts, in that order, before the push", () => {
    const steps = numberedSteps(sectionText(read(".claude/skills/open-pr/SKILL.md"), "Steps"));
    for (const n of [7, 11]) {
      const step = steps.get(n) ?? "";
      let last = -1;
      for (const part of [...ORDER, PUSH]) {
        const at = step.indexOf(part);
        expect(at, `step ${n} contains \`${part}\``).toBeGreaterThan(-1);
        expect(at, `step ${n}: \`${part}\` comes after the previous command`).toBeGreaterThan(last);
        last = at;
      }
    }
  });

  it("AC-3: open-pr step 7 says a conflict goes under Risks and does not stop the push", () => {
    const steps = numberedSteps(sectionText(read(".claude/skills/open-pr/SKILL.md"), "Steps"));
    const step7 = steps.get(7) ?? "";
    const after = step7.slice(Math.max(0, step7.indexOf("pnpm pr:conflicts")));
    expect(after, "step 7 text after `pnpm pr:conflicts`").toMatch(/Risks/);
    expect(after).toMatch(/push anyway|does not stop the push|doesn't stop the push/i);
  });

  it("AC-3: package.json has the pr:conflicts script", () => {
    const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    expect(pkg.scripts["pr:conflicts"]).toBe("node scripts/pr-conflicts.mjs");
  });

  it("AC-3: AGENTS.md Commands and Architecture map name scripts/pr-conflicts.mjs", () => {
    const agents = read("AGENTS.md");
    expect(sectionText(agents, "Commands"), "Commands").toContain("pnpm pr:conflicts");
    expect(sectionText(agents, "Commands"), "Commands names the script").toContain(
      "scripts/pr-conflicts.mjs",
    );
    expect(sectionText(agents, "Architecture map"), "Architecture map").toContain(
      "`scripts/pr-conflicts.mjs`",
    );
  });

  it("AC-5: pr-conflicts.yml triggers, concurrency, permissions, timeout, checkout, script, fork skip, no pnpm/npm", () => {
    interface Step {
      name?: string;
      uses?: string;
      run?: string;
      if?: string;
      with?: Record<string, unknown>;
    }
    const wf = parse(read(".github/workflows/pr-conflicts.yml")) as {
      on: { pull_request: { types: string[]; branches: string[] } };
      concurrency: { group: string; "cancel-in-progress": boolean };
      jobs: Record<
        string,
        { "timeout-minutes": number; permissions: Record<string, string>; steps: Step[] }
      >;
    };
    expect([...wf.on.pull_request.types].sort()).toEqual(
      ["closed", "opened", "ready_for_review", "reopened", "synchronize"].sort(),
    );
    expect(wf.on.pull_request.branches).toEqual(["main"]);
    expect(wf.concurrency.group).toBe("pr-conflicts");
    expect(wf.concurrency["cancel-in-progress"]).toBe(true);
    const jobs = Object.values(wf.jobs);
    expect(jobs).toHaveLength(1);
    const job = jobs[0]!;
    expect(job["timeout-minutes"]).toBe(5);
    expect(job.permissions).toEqual({ contents: "read", "pull-requests": "write" });

    const checkout = job.steps.find((s) => s.uses?.startsWith("actions/checkout@"));
    expect(checkout?.uses).toBe("actions/checkout@v7");
    expect(checkout?.with?.["fetch-depth"]).toBe(0);
    expect(String(checkout?.with?.ref), "checks out the default branch").toContain(
      "default_branch",
    );

    const runs = job.steps.map((s) => s.run ?? "");
    expect(runs.some((r) => r.includes("scripts/pr-conflicts.mjs --all --json"))).toBe(true);
    for (const r of runs) expect(r).not.toMatch(/\b(pnpm|npm|npx)\b/);

    const commentSteps = job.steps.filter((s) => /<!-- pr-conflicts -->/.test(s.run ?? ""));
    expect(commentSteps.length, "a step that writes the comment").toBeGreaterThan(0);
    for (const s of commentSteps) {
      expect(s.if ?? "", "fork skip").toMatch(/head\.repo\.full_name\s*==\s*github\.repository/);
    }
  });

  it("AC-5: pr-conflicts is not a required status check in ruleset-main.json", () => {
    const ruleset = JSON.parse(read("docs/github/ruleset-main.json")) as {
      rules: { type: string; parameters?: { required_status_checks?: { context: string }[] } }[];
    };
    const contexts = ruleset.rules
      .filter((r) => r.type === "required_status_checks")
      .flatMap((r) => r.parameters?.required_status_checks ?? [])
      .map((c) => c.context);
    expect(contexts.length).toBeGreaterThan(0);
    expect(contexts.some((c) => c.includes("pr-conflicts"))).toBe(false);
  });

  it("AC-6: docs/setup.md lists cross-pr-conflicts AC-6 as a pending live procedure", () => {
    const pending = tableUnder(read("docs/setup.md"), "Pending live procedures");
    const row = pending.find((r) => r.Spec === "cross-pr-conflicts" && r.Criterion === "AC-6");
    expect(row, "a cross-pr-conflicts AC-6 row").toBeDefined();
    expect(row?.State).toMatch(/^pending/);
    expect(row?.Needs).toMatch(/after merge/i);
  });

  it("AC-7: ci.yml triggers on pull_request, push to main and merge_group", () => {
    const ci = parse(read(".github/workflows/ci.yml")) as {
      on: { push?: { branches?: string[] } };
    };
    // A bare `merge_group:` parses to null, so check that the key is there, not its value.
    expect(ci.on).toHaveProperty("pull_request");
    expect(ci.on.push?.branches).toEqual(["main"]);
    expect(ci.on).toHaveProperty("merge_group");
  });

  it("AC-7: ruleset-merge-queue.json targets the default branch, has no bypass actors and only the merge_queue rule", () => {
    const path = "docs/github/ruleset-merge-queue.json";
    expect(existsSync(join(repoRoot, path)), `${path} exists`).toBe(true);
    expect(JSON.parse(read(path))).toEqual({
      name: "merge-queue",
      target: "branch",
      enforcement: "active",
      conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
      bypass_actors: [],
      rules: [
        {
          type: "merge_queue",
          parameters: {
            merge_method: "MERGE",
            grouping_strategy: "ALLGREEN",
            max_entries_to_build: 5,
            min_entries_to_merge: 1,
            max_entries_to_merge: 5,
            min_entries_to_merge_wait_minutes: 5,
            check_response_timeout_minutes: 15,
          },
        },
      ],
    });
  });

  it("AC-7: docs/setup.md has an optional merge queue row with the apply command", () => {
    const row = tableUnder(read("docs/setup.md"), "Repository settings").find((r) =>
      r["Command (human)"]?.includes(
        "gh api -X POST repos/{owner}/{repo}/rulesets --input docs/github/ruleset-merge-queue.json",
      ),
    );
    expect(row, "a Repository settings row with the merge queue apply command").toBeDefined();
    expect(row?.Step).toMatch(/optional/i);
  });

  it("AC-7: .claude/rules/pr.md names ruleset-merge-queue.json and says only org-owned repos can use it", () => {
    const line = read(".claude/rules/pr.md")
      .split("\n")
      .find((l) => l.includes("docs/github/ruleset-merge-queue.json"));
    expect(line, "a pr.md line naming the merge queue ruleset").toBeDefined();
    expect(line).toMatch(/only.*(org-owned|owned by an organization)/i);
  });
});
