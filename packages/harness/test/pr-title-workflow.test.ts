import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

/** Reads a repo file. Called inside each test, so a missing file fails only its criterion. */
const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

const WORKFLOW = ".github/workflows/pr-title.yml";
const TITLE = /\$\{\{\s*github\.event\.pull_request\.title\s*\}\}/;

interface Step {
  uses?: string;
  run?: string;
  if?: string;
  env?: Record<string, unknown>;
  with?: Record<string, unknown>;
  "continue-on-error"?: unknown;
}
interface Job {
  if?: string;
  permissions?: unknown;
  env?: Record<string, unknown>;
  "timeout-minutes"?: number;
  "continue-on-error"?: unknown;
  steps: Step[];
}
interface Workflow {
  on: Record<string, { types?: string[] } | null>;
  permissions?: unknown;
  env?: Record<string, unknown>;
  jobs: Record<string, Job>;
}

describe("commit-conventions", () => {
  it("AC-5: pr-title.yml runs on title edits and merge_group, and checks the title only through env", () => {
    const workflow = parse(read(WORKFLOW)) as Workflow;

    // Triggers. A bare `merge_group:` parses to null, so check the key, not its value.
    expect(Object.keys(workflow.on).sort()).toEqual(["merge_group", "pull_request"]);
    expect([...(workflow.on.pull_request?.types ?? [])].sort()).toEqual([
      "edited",
      "opened",
      "reopened",
      "synchronize",
    ]);

    const job = workflow.jobs["pr-title"];
    expect(job, "a job named `pr-title`").toBeDefined();
    if (!job) return;
    expect(job["timeout-minutes"]).toBe(5);
    expect(job.permissions ?? workflow.permissions).toEqual({ contents: "read" });
    // The job runs on merge_group too, so the merge queue never waits on it.
    expect(job.if, "no job-level `if`").toBeUndefined();
    expect(job["continue-on-error"], "a bad title fails the job").toBeUndefined();

    // Checkout v7 or later, without leaving the token behind.
    const checkoutAt = job.steps.findIndex((s) => s.uses?.startsWith("actions/checkout@"));
    const checkout = job.steps[checkoutAt];
    expect(checkout, "an actions/checkout step").toBeDefined();
    expect(Number(/@v(\d+)/.exec(checkout?.uses ?? "")?.[1])).toBeGreaterThanOrEqual(7);
    expect(checkout?.with?.["persist-credentials"]).toBe(false);

    // The check step: the module, the title from env, skipped on merge_group.
    const checkAt = job.steps.findIndex((s) =>
      s.run?.includes('node scripts/commit-subject.mjs --title "$PR_TITLE"'),
    );
    const check = job.steps[checkAt];
    expect(check, 'a step runs commit-subject.mjs --title "$PR_TITLE"').toBeDefined();
    expect(checkoutAt, "checkout comes before the check").toBeLessThan(checkAt);
    const env = { ...workflow.env, ...job.env, ...check?.env };
    expect(String(env["PR_TITLE"] ?? "")).toMatch(TITLE);
    expect(check?.if ?? "", "the check is skipped on merge_group").toMatch(
      /github\.event_name\s*(!=\s*'merge_group'|==\s*'pull_request')/,
    );
    expect(check?.["continue-on-error"], "a bad title fails the step").toBeUndefined();

    for (const [name, j] of Object.entries(workflow.jobs)) {
      for (const step of j.steps) {
        const run = step.run ?? "";
        expect(run, `${name}: run: never interpolates the title`).not.toContain(
          "github.event.pull_request.title",
        );
        expect(run, `${name}: needs no install`).not.toMatch(/\b(pnpm|npm|npx)\b/);
      }
    }
  });

  it("AC-6: the ruleset file requires check and pr-title, and docs/setup.md has a row to re-apply it", () => {
    const ruleset = JSON.parse(read("docs/github/ruleset-main.json")) as {
      rules: { type: string; parameters?: { required_status_checks?: { context: string }[] } }[];
    };
    const contexts = ruleset.rules
      .filter((r) => r.type === "required_status_checks")
      .flatMap((r) => r.parameters?.required_status_checks ?? [])
      .map((c) => c.context);
    expect(contexts).toEqual(["check", "pr-title"]);

    const rows = tableUnder(read("docs/setup.md"), "Repository settings").filter((r) =>
      Object.values(r).join(" ").includes("pr-title"),
    );
    expect(rows, "one Repository settings row names `pr-title`").toHaveLength(1);
    const row = rows[0] ?? {};
    expect(Object.values(row).join(" ")).toMatch(/ruleset/i);
    // `done` too, or recording the step would turn `pnpm check` red.
    expect(row.State).toMatch(/^(pending|done)\b/);
    // A PUT of the file over the live ruleset would turn the merge queue off.
    const commands = Object.values(row)
      .flatMap((cell) => cell.match(/`[^`]*`/g) ?? [])
      .filter((code) => /\bPUT\b/.test(code) && code.includes("ruleset-main.json"));
    expect(commands, "no command PUTs ruleset-main.json over the live ruleset").toEqual([]);
  });
});
