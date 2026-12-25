import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

const fixturesDir = join(import.meta.dirname, "fixtures/template-sync");
const fixture = (name: string) => join(fixturesDir, name);
const script = join(repoRoot, "scripts/template-sync.mjs");
const UPSTREAM = "sam-bush-projects/ai-bootstrap";
const REPO = "sam-bush-projects/job-alerts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/**
 * A project directory with `docs/template-sync.md` (when `ledger` is given) and
 * a fake `gh` on PATH that logs each call's arguments, one JSON array per line.
 * The fake prints `[]`, or fails when `ghFails` is set. A GET whose arguments
 * contain a key of `replies` (first match wins) prints that value instead.
 */
function project(
  ledger: string | undefined,
  ghFails = false,
  replies: Record<string, unknown> = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "template-sync-"));
  dirs.push(dir);
  if (ledger !== undefined) {
    mkdirSync(join(dir, "docs"));
    writeFileSync(join(dir, "docs/template-sync.md"), ledger);
  }
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const log = join(dir, "gh.log");
  const fake = join(bin, "gh");
  writeFileSync(
    fake,
    [
      `#!${process.execPath}`,
      `require("node:fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + "\\n");`,
      ghFails
        ? `process.stderr.write("HTTP 403: Resource not accessible\\n"); process.exit(1);`
        : [
            `const hit = Object.entries(${JSON.stringify(replies)}).find(([k]) => process.argv.join(" ").includes(k));`,
            `process.stdout.write(process.argv.includes("POST") ? JSON.stringify({ number: 7, html_url: "https://github.com/sam-bush-projects/job-alerts/issues/7" }) : JSON.stringify(hit ? hit[1] : []));`,
          ].join("\n"),
    ].join("\n"),
  );
  chmodSync(fake, 0o755);
  const calls = (): string[][] =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l) as string[])
      : [];
  return { dir, bin, calls };
}

function run(p: ReturnType<typeof project>, args: string[]) {
  const env = cleanEnv();
  env.PATH = `${p.bin}${delimiter}${env.PATH ?? ""}`;
  delete env.GITHUB_REPOSITORY;
  return spawnSync(process.execPath, [script, ...args], { cwd: p.dir, env, encoding: "utf8" });
}

const detail = (r: ReturnType<typeof run>) =>
  `status: ${r.status}\nstdout: ${JSON.stringify(r.stdout)}\nstderr: ${JSON.stringify(r.stderr)}`;

const ledger = readFileSync(fixture("ledger.md"), "utf8");

/** Checks a failed run: exit 1, one stderr line starting `template-sync:`, no gh write. */
function expectError(p: ReturnType<typeof project>, r: ReturnType<typeof run>, pattern: RegExp) {
  expect(r.status, detail(r)).toBe(1);
  const lines = r.stderr.split(/\r?\n/).filter((l) => l.trim() !== "");
  expect(lines, detail(r)).toHaveLength(1);
  expect(lines[0], detail(r)).toMatch(/^template-sync: /);
  expect(lines[0], detail(r)).toMatch(pattern);
  const writes = p.calls().filter((c) => c.includes("POST"));
  expect(writes, "no gh write").toEqual([]);
}

describe("template-sync", () => {
  it("AC-1: lists only template PRs merged since the ledger date that have no row, with no gh write", () => {
    const p = project(ledger);
    const r = run(p, ["--repo", REPO, "--input", fixture("input.json")]);
    expect(r.status, detail(r)).toBe(0);
    expect(r.stdout).toContain("#41");
    expect(r.stdout).toContain("Add the slice-size cap");
    expect(r.stdout).toContain("2026-12-15");
    expect(r.stdout).toContain(`https://github.com/${UPSTREAM}/pull/41`);
    for (const n of [37, 38, 39, 40]) {
      expect(r.stdout, `#${n} is not listed`).not.toMatch(new RegExp(`#${n}\\b`));
    }
    expect(p.calls(), "no gh call with --input").toEqual([]);
  });

  it("AC-3: with no ledger it prints a notice, exits 0 and calls no gh", () => {
    const p = project(undefined);
    const r = run(p, ["--open"]);
    expect(r.status, detail(r)).toBe(0);
    expect(r.stdout).toContain("template-sync: no ledger at docs/template-sync.md, nothing to do");
    expect(p.calls()).toEqual([]);
  });

  describe("AC-4: a bad ledger or a failed gh call is one error line and exit 1", () => {
    const cases: Array<[string, string, RegExp]> = [
      ["no Upstream line", ledger.replace(/^Upstream:.*$/m, ""), /Upstream/],
      ["a Since that is not a date", ledger.replace("Since: 2026-12-13", "Since: soon"), /Since/],
      [
        "an impossible Since date",
        ledger.replace("Since: 2026-12-13", "Since: 2026-02-30"),
        /Since/,
      ],
      ["an unknown status", ledger.replace("| skipped |", "| maybe   |"), /maybe/],
    ];
    for (const [name, text, pattern] of cases) {
      it(`AC-4: ${name}`, () => {
        const p = project(text);
        const r = run(p, ["--repo", REPO, "--input", fixture("input.json")]);
        expectError(p, r, pattern);
      });
    }

    it("AC-4: a gh call that fails", () => {
      const p = project(ledger, true);
      const r = run(p, ["--repo", REPO]);
      expectError(p, r, /gh api repos\/sam-bush-projects\/ai-bootstrap failed/);
    });

    it("AC-4: an unknown flag", () => {
      const p = project(ledger);
      const r = run(p, ["--nope"]);
      expectError(p, r, /--nope/);
    });
  });

  describe("AC-2: --open opens one issue per PR left", () => {
    const openArgs = (name: string) => ["--open", "--repo", REPO, "--input", fixture(name)];
    const posts = (p: ReturnType<typeof project>) => p.calls().filter((c) => c.includes("POST"));
    const field = (call: string[], prefix: string) =>
      call.find((a) => a.startsWith(prefix))?.slice(prefix.length);

    it("AC-2: opens one issue for the PR left, with link, date, files and the skill line", () => {
      const p = project(ledger);
      const r = run(p, openArgs("input-open.json"));
      expect(r.status, detail(r)).toBe(0);
      expect(p.calls(), "only the POST").toHaveLength(1);
      const [call] = posts(p);
      expect(call).toContain("-X");
      expect(call).toContain(`repos/${REPO}/issues`);
      expect(call).toContain("labels[]=template-sync");
      expect(call).toContain(`title=Template sync: Add the port-template skill (${UPSTREAM}#43)`);
      const body = field(call ?? [], "body=") ?? "";
      expect(body).toContain(`https://github.com/${UPSTREAM}/pull/43`);
      expect(body).toContain("2026-12-16");
      expect(body).toContain("scripts/x.mjs");
      expect(body).toContain("docs/specs/x.md");
      expect(body).toContain("Port it with the port-template skill.");
    });

    it("AC-2: two PRs left open two issues, oldest first", () => {
      const p = project(ledger);
      const r = run(p, openArgs("input-two.json"));
      expect(r.status, detail(r)).toBe(0);
      const titles = posts(p).map((c) => field(c, "title=") ?? "");
      expect(titles).toHaveLength(2);
      expect(titles[0]).toContain("#41");
      expect(titles[1]).toContain("#43");
    });

    it("AC-2: with every PR covered it prints up to date and calls no gh", () => {
      const p = project(ledger);
      const r = run(p, openArgs("input-done.json"));
      expect(r.status, detail(r)).toBe(0);
      expect(r.stdout).toContain(`template-sync: up to date with ${UPSTREAM}`);
      expect(p.calls()).toEqual([]);
    });

    it("AC-2: without --input it fetches the PR's files and lists them in the issue body", () => {
      const merged = "2026-12-16T10:00:00Z";
      const p = project(ledger, false, {
        "/pulls/43/files": [{ filename: "scripts/x.mjs" }, { filename: "docs/specs/x.md" }],
        "/pulls?": [{ number: 43, title: "Add x", merged_at: merged, updated_at: merged }],
        "/issues?": [],
        [`api repos/${UPSTREAM}`]: { default_branch: "main" },
      });
      const r = run(p, ["--open", "--repo", REPO]);
      expect(r.status, detail(r)).toBe(0);
      expect(
        p.calls().some((c) => c.join(" ").includes(`repos/${UPSTREAM}/pulls/43/files`)),
        "fetches the files",
      ).toBe(true);
      const [call] = posts(p);
      const body = field(call ?? [], "body=") ?? "";
      expect(body).toContain("- `scripts/x.mjs`");
      expect(body).toContain("- `docs/specs/x.md`");
    });

    it("AC-2: a POST that fails is one error line and exit 1", () => {
      const p = project(ledger, true);
      const r = run(p, openArgs("input-open.json"));
      expect(r.status, detail(r)).toBe(1);
      const lines = r.stderr.split(/\r?\n/).filter((l) => l.trim() !== "");
      expect(lines, detail(r)).toHaveLength(1);
      expect(lines[0], detail(r)).toMatch(/^template-sync: /);
    });
  });

  it("AC-7: AGENTS.md lists the command and the skill, and its Architecture map section names the script, the workflow and the ledger", () => {
    const agentsMd = readFileSync(join(repoRoot, "AGENTS.md"), "utf8");
    expect(
      sectionText(agentsMd, "Commands")
        .split("\n")
        .some((l) => l.startsWith("pnpm template:sync")),
      "a Commands line starts with pnpm template:sync",
    ).toBe(true);
    expect(tableUnder(agentsMd, "Skills").map((r) => r.Skill)).toContain("`port-template`");
    const map = sectionText(agentsMd, "Architecture map");
    for (const path of [
      "scripts/template-sync.mjs",
      ".github/workflows/template-sync.yml",
      "docs/template-sync.md",
    ]) {
      expect(map, `Architecture map lists ${path}`).toContain(`\`${path}\``);
    }
  });

  it("AC-5: the workflow runs daily with least privilege, v7 checkout, a timeout and no install", () => {
    const raw = readFileSync(join(repoRoot, ".github/workflows/template-sync.yml"), "utf8");
    const workflow = parse(raw) as {
      on: Record<string, unknown>;
      permissions?: Record<string, string>;
      concurrency?: unknown;
      jobs: Record<
        string,
        {
          permissions?: Record<string, string>;
          concurrency?: unknown;
          "timeout-minutes"?: number;
          steps: Array<{ uses?: string; run?: string }>;
        }
      >;
    };
    expect(Object.keys(workflow.on).sort()).toEqual(["schedule", "workflow_dispatch"]);
    const schedule = workflow.on.schedule as Array<{ cron?: string }>;
    expect(schedule.map((s) => s.cron)).toEqual(["0 14 * * *"]);

    const jobs = Object.values(workflow.jobs);
    expect(jobs.length).toBeGreaterThan(0);
    const expected = { contents: "read", issues: "write" };
    for (const job of jobs) {
      expect(job.permissions ?? workflow.permissions, "permissions exactly").toEqual(expected);
      if (job.permissions !== undefined && workflow.permissions !== undefined) {
        expect(workflow.permissions).toEqual(job.permissions);
      }
      expect(job["timeout-minutes"], "timeout-minutes").toBeTypeOf("number");
      for (const step of job.steps) {
        if (step.uses?.startsWith("actions/checkout@")) {
          const n = Number(/@v(\d+)/.exec(step.uses)?.[1]);
          expect(n, "checkout v7 or later").toBeGreaterThanOrEqual(7);
        }
        expect(step.run ?? "", "no pnpm install").not.toMatch(/pnpm\s+install/);
      }
    }
    expect(
      workflow.concurrency !== undefined || jobs.every((j) => j.concurrency !== undefined),
      "a concurrency group",
    ).toBe(true);
    expect(
      jobs.some((j) =>
        j.steps.some((s) => (s.run ?? "").includes("scripts/template-sync.mjs --open")),
      ),
      "a step runs template-sync --open",
    ).toBe(true);
    const secrets = [...raw.matchAll(/\$\{\{\s*secrets\.(\w+)/g)].map((m) => m[1]);
    for (const name of secrets) expect(name).toBe("GITHUB_TOKEN");
  });
});
