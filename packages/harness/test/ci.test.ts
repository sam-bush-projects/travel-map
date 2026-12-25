import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { repoRoot } from "../src/repo.js";

interface Step {
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
}
interface Job {
  "timeout-minutes"?: number;
  steps: Step[];
}
interface Workflow {
  on: {
    pull_request?: unknown;
    push?: { branches?: string[] };
  };
  jobs: Record<string, Job>;
}

const workflow = parse(
  readFileSync(join(repoRoot, ".github/workflows/ci.yml"), "utf8"),
) as Workflow;

/** Major version of a `uses: owner/repo@vN` reference, or NaN. */
function majorVersion(uses: string): number {
  const match = /@v(\d+)/.exec(uses);
  return match?.[1] ? Number(match[1]) : Number.NaN;
}

describe("fast-feedback", () => {
  it("AC-8: the CI check job is triggered, pinned and capped as the spec requires", () => {
    expect(workflow.on).toHaveProperty("pull_request");
    expect(workflow.on.push?.branches).toContain("main");

    const job = workflow.jobs["check"];
    expect(job, "a job named `check`").toBeDefined();
    if (!job) return;

    expect(job["timeout-minutes"]).toBeGreaterThan(0);
    expect(job["timeout-minutes"]).toBeLessThanOrEqual(15);

    const checkout = job.steps.find((s) => s.uses?.startsWith("actions/checkout@"));
    expect(checkout, "an actions/checkout step").toBeDefined();
    // The repo uses SHA-256 object IDs: checkout v7 or later is required.
    expect(majorVersion(checkout?.uses ?? "")).toBeGreaterThanOrEqual(7);

    const setupNode = job.steps.find((s) => s.uses?.startsWith("actions/setup-node@"));
    expect(setupNode?.with?.["node-version-file"]).toBe(".nvmrc");

    const runs = job.steps.map((s) => s.run ?? "").join("\n");
    expect(runs).toMatch(/pnpm install --frozen-lockfile/);
    expect(runs).toMatch(/pnpm check/);
  });
});

describe("test-pyramid", () => {
  it("AC-9: one generic e2e command runs every package's e2e tests, and CI calls it", () => {
    const rootPackage = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    expect(rootPackage.scripts["test:e2e"]).toBe("pnpm -r --if-present run test:e2e");
    expect(rootPackage.scripts).not.toHaveProperty("test:harness-e2e");

    const runs = (workflow.jobs["check"]?.steps ?? []).map((s) => s.run ?? "");
    expect(runs).toContain("pnpm test:e2e");
    expect(runs.join("\n")).not.toContain("test:harness-e2e");
  });
});
