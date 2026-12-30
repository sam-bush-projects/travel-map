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
import { join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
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

// AC-9: the workflow's two shell steps, run with stubs. `jq` is the real one.

interface Scenario {
  /** Open PR numbers, as `gh api .../pulls` lists them. */
  open: number[];
  /** How many times `git fetch` of a PR's ref fails before it works. */
  fetchFailures?: Record<number, number>;
  /** PRs that already have a `<!-- pr-conflicts -->` comment. */
  commented?: number[];
  /** What the script reports, for the refs it is given. */
  mainConflicts?: number[];
  conflicting?: number[];
}

/** The comment id the `gh` stub gives a PR's marker comment. */
const commentId = (pr: number) => pr * 1000 + 1;

/** Shared head of each stub: it reads the scenario and logs its arguments. */
const STUB_HEAD = `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const root = path.dirname(__dirname);
const args = process.argv.slice(2);
const scenario = JSON.parse(fs.readFileSync(path.join(root, "scenario.json"), "utf8"));
const log = (name, entry) => fs.appendFileSync(path.join(root, name + ".log"), JSON.stringify(entry) + "\\n");
const fail = (message, code) => { process.stderr.write(message + "\\n"); process.exit(code); };
`;

const STUBS: Record<string, string> = {
  gh: `
const url = args.find((a) => a.startsWith("repos/")) ?? "";
const flag = args.findIndex((a) => a === "-X" || a === "--method");
const fields = args.filter((a, i) => ["-f", "-F", "--field", "--raw-field"].includes(args[i - 1]));
const method = flag >= 0 ? args[flag + 1] : fields.length || args.includes("--input") ? "POST" : "GET";
if (method !== "GET") {
  log("writes", { method, url, body: (fields.find((f) => f.startsWith("body=")) ?? "").slice(5) });
} else if (/\\/pulls\\?/.test(url)) {
  for (const n of scenario.open) console.log(n);
} else {
  const n = Number((/\\/issues\\/(\\d+)\\/comments/.exec(url) ?? fail("gh stub: " + args.join(" "), 1))[1]);
  if ((scenario.commented ?? []).includes(n)) console.log(n * 1000 + 1);
}
`,
  git: `
if (!args.includes("fetch")) process.exit(0);
const file = path.join(root, "attempts.json");
const attempts = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
let missing;
for (const arg of args) {
  const n = /refs\\/pull\\/(\\d+)\\/head/.exec(arg)?.[1];
  if (!n) continue;
  attempts[n] = (attempts[n] ?? 0) + 1;
  if (attempts[n] <= (scenario.fetchFailures?.[n] ?? 0)) missing ??= n;
}
fs.writeFileSync(file, JSON.stringify(attempts));
if (missing) fail("fatal: couldn't find remote ref refs/pull/" + missing + "/head", 128);
`,
  node: `
log("node", args);
const given = args.map((a) => /^origin\\/pr\\/(\\d+)$/.exec(a)?.[1]).filter(Boolean);
const comments = {};
for (const n of given) {
  if ((scenario.conflicting ?? []).includes(Number(n))) comments[n] = "<!-- pr-conflicts -->\\nconflict of " + n;
}
const mainConflicts = given.filter((n) => (scenario.mainConflicts ?? []).includes(Number(n)));
console.log(JSON.stringify({ mainConflicts, comments }));
`,
  sleep: `
log("sleep", args);
`,
};

const temps: string[] = [];

/** Runs the find step, then, if it passed, the comment step, in one temp working directory. */
function runSteps(scenario: Scenario) {
  const wf = parse(read(".github/workflows/pr-conflicts.yml")) as {
    jobs: Record<string, { steps: { run?: string }[] }>;
  };
  const runs = Object.values(wf.jobs).flatMap((job) => job.steps.map((s) => s.run ?? ""));
  const find = runs.find((r) => r.includes("scripts/pr-conflicts.mjs"));
  const comment = runs.find((r) => r.includes("<!-- pr-conflicts -->"));
  if (!find || !comment) throw new Error("pr-conflicts.yml: a shell step is missing");

  const root = mkdtempSync(join(tmpdir(), "pr-conflicts-steps-"));
  temps.push(root);
  const bin = join(root, "bin");
  const work = join(root, "work");
  mkdirSync(bin);
  mkdirSync(work);
  writeFileSync(join(root, "scenario.json"), JSON.stringify(scenario));
  for (const [name, body] of Object.entries(STUBS)) {
    writeFileSync(join(bin, name), STUB_HEAD + body);
    chmodSync(join(bin, name), 0o755);
  }
  const summary = join(root, "summary.md");
  writeFileSync(summary, "");

  const step = (name: string, script: string) => {
    const file = join(root, `${name}.sh`);
    writeFileSync(file, script);
    // GitHub's default shell for a `run` step is `bash -e`.
    return spawnSync("bash", ["-e", file], {
      cwd: work,
      encoding: "utf8",
      env: {
        ...cleanEnv(),
        PATH: `${bin}:${process.env.PATH}`,
        GH_TOKEN: "stub",
        GITHUB_REPOSITORY: "owner/repo",
        GITHUB_STEP_SUMMARY: summary,
        RUNNER_TEMP: work,
      },
    });
  };
  const logged = <T>(name: string): T[] => {
    const file = join(root, `${name}.log`);
    if (!existsSync(file)) return [];
    return readFileSync(file, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as T);
  };

  const found = step("find", find);
  const commented = found.status === 0 ? step("comment", comment) : undefined;
  const writes = logged<{ method: string; url: string; body: string }>("writes");
  const attempts = join(root, "attempts.json");

  return {
    found,
    commented,
    summary: readFileSync(summary, "utf8"),
    sleeps: logged<string[]>("sleep"),
    scriptCalls: logged<string[]>("node"),
    attempts: existsSync(attempts)
      ? (JSON.parse(readFileSync(attempts, "utf8")) as Record<string, number>)
      : {},
    /** The writes to one PR's comments: a new comment, or an edit of its marker comment. */
    writesFor: (pr: number) =>
      writes.filter(
        (w) =>
          w.url.endsWith(`/issues/${pr}/comments`) ||
          w.url.endsWith(`/issues/comments/${commentId(pr)}`),
      ),
  };
}

function expectPassed(result: ReturnType<typeof runSteps>) {
  expect(result.found.status, `find step: ${result.found.stderr}`).toBe(0);
  expect(result.commented?.status, `comment step: ${result.commented?.stderr}`).toBe(0);
}

/** The PR refs the script was run with. It is run once. */
function checkedRefs(result: ReturnType<typeof runSteps>): string[] {
  expect(result.scriptCalls).toHaveLength(1);
  const args = result.scriptCalls[0]!;
  expect(args.slice(0, 3)).toEqual(["scripts/pr-conflicts.mjs", "--all", "--json"]);
  return args.slice(3).sort();
}

const NO_CONFLICTS = "<!-- pr-conflicts -->\n\nNo conflicts with other open PRs.";

describe("cross-pr-conflicts", () => {
  afterEach(() => {
    for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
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
      concurrency: { group: string; queue?: string; "cancel-in-progress"?: boolean };
      jobs: Record<
        string,
        { "timeout-minutes": number; permissions: Record<string, string>; steps: Step[] }
      >;
    };
    expect([...wf.on.pull_request.types].sort()).toEqual(
      ["closed", "opened", "ready_for_review", "reopened", "synchronize"].sort(),
    );
    expect(wf.on.pull_request.branches).toEqual(["main"]);
    // Exactly these two keys: runs wait in line, and `cancel-in-progress` is not set.
    expect(wf.concurrency).toEqual({ group: "pr-conflicts", queue: "max" });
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

  it("AC-9: a PR whose ref fetch fails once is fetched again and checked", () => {
    const result = runSteps({ open: [11, 12], fetchFailures: { 12: 1 }, conflicting: [11, 12] });

    expectPassed(result);
    expect(checkedRefs(result)).toEqual(["origin/pr/11", "origin/pr/12"]);
    expect(result.sleeps).toEqual([["5"]]);
    expect(result.writesFor(12)).toEqual([
      expect.objectContaining({ method: "POST", body: "<!-- pr-conflicts -->\nconflict of 12" }),
    ]);
  });

  it("AC-9: a PR whose ref fetch fails three times is left out, named in the job summary, and keeps its comment", () => {
    // 47 is part of 4712, so a loose match on the left-out list would skip 47 too.
    const result = runSteps({
      open: [47, 4712, 13],
      fetchFailures: { 4712: 3 },
      commented: [47, 4712],
      conflicting: [13],
    });

    expectPassed(result);
    expect(result.attempts["4712"], "tries of the missing ref").toBe(3);
    expect(result.sleeps).toEqual([["5"], ["5"]]);
    expect(checkedRefs(result)).toEqual(["origin/pr/13", "origin/pr/47"]);
    expect(result.summary).toMatch(/\b4712\b/);
    expect(result.writesFor(4712), "writes for the left-out PR").toEqual([]);
    // Checked PRs are still written: an old comment is cleared, a new conflict is posted.
    expect(result.writesFor(47)).toEqual([
      expect.objectContaining({ method: "PATCH", body: NO_CONFLICTS }),
    ]);
    expect(result.writesFor(13)).toEqual([expect.objectContaining({ method: "POST" })]);
  });

  it("AC-9: a PR in mainConflicts gets no comment write, and a checked PR's old comment is still edited", () => {
    const result = runSteps({
      open: [21, 22, 23, 24],
      commented: [21, 23, 24],
      mainConflicts: [21, 22],
      conflicting: [24],
    });

    expectPassed(result);
    expect(result.writesFor(21), "in mainConflicts, with a comment").toEqual([]);
    expect(result.writesFor(22), "in mainConflicts, without a comment").toEqual([]);
    expect(result.writesFor(23)).toEqual([
      expect.objectContaining({ method: "PATCH", body: NO_CONFLICTS }),
    ]);
    expect(result.writesFor(24)).toEqual([
      expect.objectContaining({ method: "PATCH", body: "<!-- pr-conflicts -->\nconflict of 24" }),
    ]);
  });
});
