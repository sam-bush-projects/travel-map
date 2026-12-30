import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { repoRoot } from "../src/repo.js";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

interface Step {
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}
interface Workflow {
  on: unknown;
  permissions?: unknown;
  jobs: Record<string, { permissions?: unknown; environment?: unknown; steps: Step[] }>;
}

describe("public-launch", () => {
  it("AC-1: publishes only on a push to main, only the built site, with the token in one step", () => {
    const workflow = parse(read(".github/workflows/publish.yml")) as Workflow;
    expect(workflow.on).toEqual({ push: { branches: ["main"] } });
    const jobs = Object.values(workflow.jobs);
    expect(jobs).toHaveLength(1);
    const job = jobs[0]!;
    expect(job.permissions ?? workflow.permissions).toEqual({ contents: "read" });
    expect(job.environment).toBe("production"); // the environment only `main` can use

    const checkout = job.steps.find((s) => s.uses?.startsWith("actions/checkout@"));
    expect(Number(/@v(\d+)/.exec(checkout?.uses ?? "")?.[1])).toBeGreaterThanOrEqual(7);
    expect(checkout?.with?.["persist-credentials"]).toBe(false);

    const at = job.steps.findIndex((s) => /wrangler deploy/.test(s.run ?? ""));
    const publish = job.steps[at];
    expect(publish?.env).toEqual({
      CLOUDFLARE_API_TOKEN: "${{ secrets.CLOUDFLARE_API_TOKEN }}",
      CLOUDFLARE_ACCOUNT_ID: "${{ vars.CLOUDFLARE_ACCOUNT_ID }}",
    });
    expect(JSON.stringify(workflow).match(/\bsecrets\b/g), "named nowhere else").toHaveLength(1);
    const built = job.steps.findIndex((s) => /\bbuild\b/.test(s.run ?? ""));
    expect(built, "a build step before the publish step").toBeGreaterThanOrEqual(0);
    expect(built).toBeLessThan(at);

    const config = JSON.parse(read("packages/web/wrangler.json")) as Record<string, unknown>;
    expect(config.assets).toEqual(expect.objectContaining({ directory: "./dist" }));
    expect(config.main, "no script").toBeUndefined();
    expect(config).toMatchObject({ workers_dev: false, preview_urls: false });
    expect(config.routes).toEqual([{ pattern: "travel-map.samuelbush.me", custom_domain: true }]);
    const web = JSON.parse(read("packages/web/package.json")) as {
      devDependencies: Record<string, string>;
    };
    expect(web.devDependencies.wrangler, "pinned").toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("AC-5: tells Cloudflare to add no script to any page, and leaves the other files compressed", () => {
    const rules = new Map<string, string[]>();
    let lines: string[] = [];
    for (const line of read("packages/web/public/_headers").split("\n")) {
      if (/^\s*(#|$)/.test(line)) continue;
      if (/^\s/.test(line)) lines.push(line.trim());
      else rules.set(line.trim(), (lines = []));
    }
    const pages = readdirSync(join(repoRoot, "packages/web/public"))
      .filter((file) => file.endsWith(".html"))
      .map((file) => `/${file.replace(/\.html$/, "")}`); // the address Cloudflare serves it at
    expect(pages).toContain("/privacy");
    const untouched = [...rules].filter(([, headers]) =>
      headers.includes("Cache-Control: public, max-age=0, must-revalidate, no-transform"),
    );
    expect(untouched.map(([path]) => path).sort()).toEqual(["/", ...pages].sort());
    expect(read("packages/web/public/_headers").match(/^\s+Cache-Control:/gm)).toHaveLength(
      untouched.length,
    );
  });
});
