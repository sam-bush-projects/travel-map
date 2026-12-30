import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { runInNewContext } from "node:vm";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

const SCRIPT = "scripts/conflict-autofix.mjs";
const WORKFLOW = ".github/workflows/conflict-autofix.yml";
const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

type Step = {
  id?: string;
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, unknown>;
};
type Concurrency = { group: string; "cancel-in-progress": boolean };
type Job = { if?: string; permissions: object; concurrency?: Concurrency; steps: Step[] };
type Workflow = { on: object; concurrency?: Concurrency; jobs: { find: Job; fix: Job } };
function workflow(): Workflow {
  expect(existsSync(join(repoRoot, WORKFLOW)), `${WORKFLOW} exists`).toBe(true);
  return parse(read(WORKFLOW)) as Workflow;
}

/** The context of a run; GitHub's `==`, `&&`, `||` and `format()` read the same in JavaScript. */
const context = (event_name: string, event?: string) => ({
  github: { event_name, run_id: 77, event: { workflow_run: { event } } },
  format: (text: string, ...args: unknown[]) =>
    text.replace(/\{(\d)\}/g, (_, i) => String(args[+i])),
});
const fill = (text: string, ctx: object) =>
  text.replace(/\$\{\{(.*?)\}\}/gs, (_, expr: string) => String(runInNewContext(expr, { ...ctx })));

const tmpDirs: string[] = [];
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Logs each call; lists the comment ids in $COMMENTS, as the step's --jq filter would. */
const GH_STUB = `#!/bin/sh
printf '%s\\n' "$*" >> gh.log
case "$*" in *"/comments?per_page=100"*) [ -z "$COMMENTS" ] || echo "$COMMENTS" ;; esac
`;
/** Stands in for the label step's one jq call. cross-pr-conflicts.test.ts needs the real jq, for another workflow. */
const JQ_STUB = `#!/usr/bin/env node
const files = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
console.log(files.map((file) => "    " + file).join("\\n"));
`;

/**
 * Runs a step's shell script the way Actions does, in a temp repo that also stands in for GitHub:
 * branch `merged` contains main, branch `behind` doesn't. `gh` and `jq` are stubs.
 */
function runStep(step: Step | undefined, env: (mainSha: string) => Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "conflict-autofix-step-"));
  tmpDirs.push(dir);
  const id = ["user.name=harness", "user.email=harness@example.invalid", "commit.gpgsign=false"];
  const git = (...args: string[]): string => {
    const all = [...id.flatMap((c) => ["-c", c]), ...args];
    const r = spawnSync("git", all, { cwd: dir, env: cleanEnv(), encoding: "utf8" });
    expect(r.status, `git ${args.join(" ")}: ${r.stderr}`).toBe(0);
    return r.stdout.trim();
  };
  git("init", "-q", "-b", "main", "--object-format=sha256");
  git("commit", "-q", "--no-verify", "--allow-empty", "-m", "base");
  git("branch", "behind");
  git("commit", "-q", "--no-verify", "--allow-empty", "-m", "main");
  git("branch", "merged");
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin/gh"), GH_STUB, { mode: 0o755 });
  writeFileSync(join(dir, "bin/jq"), JQ_STUB, { mode: 0o755 });
  for (const file of ["gh.log", "summary", "output"]) writeFileSync(join(dir, file), "");
  const r = spawnSync("bash", ["-e", "-c", step?.run ?? "exit 99"], {
    cwd: dir,
    encoding: "utf8",
    env: {
      ...cleanEnv(),
      PATH: [join(dir, "bin"), process.env.PATH].join(delimiter),
      GITHUB_REPOSITORY: "acme/widgets",
      GITHUB_STEP_SUMMARY: join(dir, "summary"),
      GITHUB_OUTPUT: join(dir, "output"),
      RUNNER_TEMP: dir,
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: `url.${dir}.insteadOf`,
      GIT_CONFIG_VALUE_0: "https://github.com/acme/widgets.git",
      ...env(git("rev-parse", "main")),
    },
  });
  const file = (name: string) => readFileSync(join(dir, name), "utf8");
  return { ...r, gh: file("gh.log"), summary: file("summary"), output: file("output") };
}

/** Runs job fix's last step for PR 12, by default just after Claude finished without a push. */
function labelStep(o: Record<string, string> = {}) {
  return runStep(workflow().jobs.fix.steps.at(-1), (mainSha) => ({
    PR: "12",
    BRANCH: "behind",
    MAIN_SHA: mainSha,
    FILES: '["docs/a.md","b c.md"]',
    OUTCOME: "success",
    STARTED: String(Math.floor(Date.now() / 1000)),
    LOG: "",
    COMMENTS: "",
    ...o,
  }));
}
const LABEL = "-X POST repos/acme/widgets/issues/12/labels -f labels[]=conflict-autofix-failed";

describe("conflict-autofix", () => {
  it("AC-3: runs on main's ci run and on dispatch, one at a time; a PR's ci run never starts or displaces a fix", () => {
    const { on, concurrency, jobs } = workflow();
    expect(on).toEqual({
      workflow_run: { workflows: ["ci"], types: ["requested"], branches: ["main"] },
      workflow_dispatch: { inputs: { pr: expect.anything() as unknown } },
    });
    const [push, dispatch] = [context("workflow_run", "push"), context("workflow_dispatch")];
    const prRun = context("workflow_run", "pull_request"); // also a fork PR from a branch named main
    const starts = (ctx: object) =>
      Boolean(runInNewContext(fill(jobs.find.if ?? "true", ctx), { ...ctx }));
    expect([push, dispatch, prRun].map(starts)).toEqual([true, true, false]);
    // A skipped job takes no job-level group, but a skipped run does take a workflow-level one.
    for (const c of concurrency ? [concurrency] : [jobs.find.concurrency, jobs.fix.concurrency]) {
      expect(c?.["cancel-in-progress"]).toBe(false);
      for (const ctx of [push, dispatch])
        expect(fill(c?.group ?? "", ctx)).toBe("conflict-autofix");
    }
    if (concurrency) expect(fill(concurrency.group, prRun)).not.toBe("conflict-autofix");
  });

  it("AC-3: job find is read-only, runs main's script, and skips with a notice when the secret is unset", () => {
    const { find } = workflow().jobs;
    expect(find.permissions).toEqual({ contents: "read", "pull-requests": "read" });
    const checkout = find.steps.find((s) => s.uses?.startsWith("actions/checkout@"));
    expect(checkout?.uses).toBe("actions/checkout@v7");
    expect(checkout?.with?.["fetch-depth"]).toBe(0);
    expect(checkout?.with?.ref).toMatch(/default_branch/);
    const text = find.steps.map((s) => s.run ?? "").join("\n");
    expect(text).toContain(`node ${SCRIPT} --list`);
    expect(JSON.stringify(find)).toContain("secrets.CLAUDE_CODE_OAUTH_TOKEN");
    expect(text).toMatch(/CLAUDE_CODE_OAUTH_TOKEN[^]*GITHUB_STEP_SUMMARY/);
  });

  it("AC-3: job fix gives Claude exactly the allowed tools and no github_token, and always labels and comments", () => {
    const { find, fix } = workflow().jobs;
    const write = {
      contents: "write",
      "pull-requests": "write",
      issues: "write",
      "id-token": "write",
    };
    expect(fix.permissions).toEqual(write);
    expect(fix).toMatchObject({ strategy: { "max-parallel": 1 }, "timeout-minutes": 15 });
    const claude = fix.steps.find((s) => s.uses === "anthropics/claude-code-action@v1")?.with;
    expect(claude?.claude_code_oauth_token).toBe("${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}");
    expect(claude).not.toHaveProperty("github_token");
    expect(claude?.allowed_bots).toBe("github-merge-queue[bot]");
    const args = String(claude?.claude_args);
    expect(args).toMatch(/--setting-sources user(?![\w,])/);
    expect(args).toMatch(/--max-turns 20(?!\d)/);
    const deny = ["pnpm", "npm", "npx", "node"].map((tool) => `Bash(${tool} *)`);
    expect(JSON.parse(/--settings '([^']+)'/.exec(args)?.[1] ?? "{}")).toMatchObject({
      sandbox: { enabled: false },
      permissions: { deny: expect.arrayContaining(deny) as unknown },
    });
    const allowed = [...args.matchAll(/--allowed-?tools "([^"]*)"/gi)].map((m) =>
      m[1]?.replace(/\$\{\{\s*matrix\.[\w.]*branch\s*\}\}/, "<branch>"),
    );
    const git = ["status", "diff", "log", "show", "add", "commit"].map((c) => `Bash(git ${c}:*)`);
    const push = "Bash(git push origin HEAD:<branch>)";
    expect(allowed).toEqual([["Read,Edit,Grep,Glob", ...git, push].join(",")]);

    // Branch names, file names and the `pr` input reach shell steps only through env.
    for (const run of [...find.steps, ...fix.steps].map((s) => s.run ?? "")) {
      expect(run).not.toMatch(/\b(pnpm|npm|npx)\b/);
      for (const [expr] of run.matchAll(/\$\{\{.*?\}\}/gs))
        expect(expr).not.toMatch(/needs\.|inputs|(?<!default_)branch|files|head|toJSON/i);
    }
    const last = fix.steps.at(-1);
    expect(last?.if).toMatch(/always\(\)/);
    for (const text of [
      "<!-- conflict-autofix -->",
      "conflict-autofix-failed",
      "git merge-base --is-ancestor",
      "Merge main by hand (open-pr step 11), then remove the label.",
    ])
      expect(last?.run).toContain(text);
  });

  it("AC-3: the prompt tells Claude to keep each file's final newline, and to check it before the commit", () => {
    const { steps } = workflow().jobs.fix;
    const claude = steps.find((s) => s.uses === "anthropics/claude-code-action@v1")?.with;
    const prompt = String(claude?.prompt);
    const newline = prompt.indexOf("Keep the newline at the end of each file.");
    expect(newline).toBeGreaterThan(-1);
    expect(prompt).toContain("`\\ No newline at end of file` under a `+` or unchanged line");
    expect(prompt.indexOf("git commit --no-edit")).toBeGreaterThan(newline);
  });

  it("AC-3: with the secret unset, job find's list step writes a notice, lists nothing and exits 0", () => {
    const list = workflow().jobs.find.steps.find((s) => s.id === "list");
    const r = runStep(list, () => ({ HAS_SECRET: "false", ONLY: "" }));
    expect(r.status, r.stderr).toBe(0);
    expect(r.summary).toMatch(/^conflict-autofix: off, .*CLAUDE_CODE_OAUTH_TOKEN/);
    expect([r.output, r.gh], "no `prs` output, so job fix is skipped; no API call").toEqual([
      "",
      "",
    ]);
  });

  it("AC-3: the last step leaves a PR that has main alone, and labels and comments on one that doesn't", () => {
    const merged = labelStep({ BRANCH: "merged" });
    expect(merged.status, merged.stderr).toBe(0);
    expect(merged.summary).toContain("merged main into #12");
    expect(merged.gh).not.toContain("api");

    const declined = labelStep();
    expect(declined.status, declined.stderr).toBe(0);
    expect(declined.gh).toContain(LABEL);
    expect(declined.gh).toContain(
      "-X POST repos/acme/widgets/issues/12/comments -f body=<!-- conflict-autofix -->\n",
    );
    expect(declined.gh).toContain("\n    docs/a.md\n    b c.md\n");

    const again = labelStep({ COMMENTS: "501\n502" });
    expect(again.status, again.stderr).toBe(0);
    expect(again.gh).toContain("-X PATCH repos/acme/widgets/issues/comments/501 -f body=");
    expect(again.gh).not.toMatch(/-X POST \S*\/comments/);
  });

  it("AC-3: the last step fails without labelling when Claude broke, but labels when it ran out of turns or time", () => {
    // An empty outcome means the action never ran; an unknown commit is a script error.
    for (const o of [{ OUTCOME: "failure" }, { OUTCOME: "" }, { MAIN_SHA: "0".repeat(64) }]) {
      const broke = labelStep(o);
      expect(broke.status, JSON.stringify(o)).not.toBe(0);
      expect(broke.gh, JSON.stringify(o)).not.toContain("api");
    }
    const log = join(mkdtempSync(join(tmpdir(), "conflict-autofix-log-")), "log.json");
    tmpDirs.push(join(log, ".."));
    writeFileSync(log, '[{"type":"result","subtype":"error_max_turns"}]');
    const tenMinutesAgo = String(Math.floor(Date.now() / 1000) - 600);
    for (const o of [{ LOG: log }, { STARTED: tenMinutesAgo }]) {
      const ranOut = labelStep({ OUTCOME: "failure", ...o });
      expect(ranOut.status, ranOut.stderr).toBe(0);
      expect(ranOut.gh, JSON.stringify(o)).toContain(LABEL);
    }
  });

  it("AC-4: package.json and AGENTS.md (Commands, Architecture map, Limits) name the script, the workflow and the three caps; .claude/rules/pr.md has the fork rule", () => {
    const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    expect(pkg.scripts["conflict:autofix"]).toBe(`node ${SCRIPT}`);
    const agents = read("AGENTS.md");
    const commands = sectionText(agents, "Commands");
    expect(commands).toContain(SCRIPT);
    expect(commands).toMatch(/conflict-autofix(\.yml| workflow)/);
    const map = sectionText(agents, "Architecture map");
    for (const path of [SCRIPT, WORKFLOW]) expect(map).toContain(`\`${path}\``);
    const limits = tableUnder(agents, "Limits").filter((r) =>
      r.Limit?.startsWith("Conflict autofix"),
    );
    expect(limits.map((r) => [r.Limit, r.Value, r["Set in"]])).toEqual([
      ["Conflict autofix `--max-turns`", "20", `\`${WORKFLOW}\``],
      ["Conflict autofix job timeout", "15 min", `\`${WORKFLOW}\``],
      ["Conflict autofix PRs per run", "5", `\`${SCRIPT}\``],
    ]);
    const lines = read(".claude/rules/pr.md").split("\n");
    const bullet = lines.find((l) => l.includes("conflict-autofix.yml"));
    for (const rule of [/merge commit/i, /same-repo/i, /never[^.]*fork|fork[^.]*never/i])
      expect(bullet).toMatch(rule);
  });

  it("AC-4: docs/setup.md has conflict-autofix rows for the secret, the app, both labels and AC-5", () => {
    const setup = read("docs/setup.md");
    const rows = sectionText(setup, "Repository settings").split("\n");
    for (const text of [
      "gh secret set CLAUDE_CODE_OAUTH_TOKEN",
      "https://github.com/apps/claude",
      "gh label create conflict-autofix-failed",
      "gh label create no-conflict-autofix",
    ]) {
      const row = rows.find(
        (l) => l.startsWith("|") && l.includes(text) && l.includes("conflict-autofix"),
      );
      expect(row, `a conflict-autofix row with ${text}`).toBeDefined();
    }
    const live = tableUnder(setup, "Pending live procedures").find(
      (r) => r.Spec === "conflict-autofix",
    );
    expect(live?.Criterion, "the live procedure row").toBe("AC-5");
  });

  it("AC-4: open-pr step 11 removes the conflict-autofix-failed label after the push", () => {
    const skill = read(".claude/skills/open-pr/SKILL.md");
    const step11 = skill.slice(skill.indexOf("\n11. "), skill.indexOf("\n12. "));
    const push = step11.indexOf("git push origin <branch>");
    const remove = step11.search(/gh api -X DELETE \S*\/labels\/conflict-autofix-failed/);
    expect(push).toBeGreaterThan(-1);
    expect(remove, "step 11 deletes the label, after the push").toBeGreaterThan(push);
  });
});
