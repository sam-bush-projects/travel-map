import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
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
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

const fixturesDir = join(import.meta.dirname, "fixtures/setup-check");
const scenario = (name: string) => join(fixturesDir, "scenarios", name);
const specIndex = (name: string) => join(fixturesDir, "spec-index", name);

const SUMMARY = /^setup-check: (\d+) ok, (\d+) fail, (\d+) info$/;

let workDir: string;
/** Directory with only the fake `gh` wrapper in it. */
let ghBin: string;
/** Empty directory: `gh` is not found on this PATH. */
let emptyBin: string;
let trees = 0;

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), "setup-check-"));
  ghBin = join(workDir, "bin");
  emptyBin = join(workDir, "empty-bin");
  mkdirSync(ghBin);
  mkdirSync(emptyBin);
  // A shell wrapper, so PATH can hold the fake gh alone and still find node.
  const wrapper = join(ghBin, "gh");
  writeFileSync(
    wrapper,
    `#!/bin/sh\nexec '${process.execPath}' '${join(fixturesDir, "gh.mjs")}' "$@"\n`,
  );
  chmodSync(wrapper, 0o755);
});

afterAll(() => {
  if (workDir) rmSync(workDir, { recursive: true, force: true });
});

/**
 * A throwaway tree with the real script and ruleset file, and a fixture spec
 * index at `docs/specs/README.md`. The script is copied only if it exists, so
 * before it is written the run fails with node's "Cannot find module".
 */
function makeTree(index: string): string {
  const tree = join(workDir, `tree-${trees++}`);
  mkdirSync(join(tree, "scripts"), { recursive: true });
  mkdirSync(join(tree, "docs/github"), { recursive: true });
  mkdirSync(join(tree, "docs/specs"), { recursive: true });
  const script = join(repoRoot, "scripts/setup-check.mjs");
  if (existsSync(script)) copyFileSync(script, join(tree, "scripts/setup-check.mjs"));
  copyFileSync(
    join(repoRoot, "docs/github/ruleset-main.json"),
    join(tree, "docs/github/ruleset-main.json"),
  );
  copyFileSync(specIndex(index), join(tree, "docs/specs/README.md"));
  return tree;
}

interface RunOptions {
  index?: string;
  path?: string;
}

/** Runs the script in a fresh tree against a scenario, the way `pnpm setup:check --repo o/r` does. */
function run(name: string, { index = "none-pending.md", path }: RunOptions = {}) {
  const tree = makeTree(index);
  return spawnSync(process.execPath, ["scripts/setup-check.mjs", "--repo", "o/r"], {
    cwd: tree,
    env: { ...cleanEnv(), PATH: path ?? ghBin, SETUP_CHECK_FIXTURE: scenario(name) },
    encoding: "utf8",
  });
}

type Result = ReturnType<typeof run>;

const detail = (r: Result) =>
  `status: ${r.status}\nstdout: ${JSON.stringify(r.stdout)}\nstderr: ${JSON.stringify(r.stderr)}`;

const lines = (text: string) => text.split(/\r?\n/).filter((l) => l.trim() !== "");

/** Output lines for one check: `ok <name>`, `fail <name>: …` or `info <name>: …`. */
const linesFor = (r: Result, check: string) =>
  lines(r.stdout).filter((l) => new RegExp(`^(ok|fail|info) ${check}(:|$)`).test(l));

/** The single line for `check`, which must have the given kind. */
function expectLine(r: Result, kind: "ok" | "fail" | "info", check: string): string {
  const found = linesFor(r, check);
  expect(found, `one line for ${check}\n${detail(r)}`).toHaveLength(1);
  const line = found[0] ?? "";
  expect(line, detail(r)).toMatch(
    kind === "ok" ? new RegExp(`^ok ${check}$`) : new RegExp(`^${kind} ${check}: \\S`),
  );
  return line;
}

/** The summary counts from the last line, checked against the lines above it. */
function summary(r: Result): { ok: number; fail: number; info: number } {
  const out = lines(r.stdout);
  const last = out.at(-1) ?? "";
  const match = SUMMARY.exec(last);
  expect(match, `last line is the summary\n${detail(r)}`).not.toBeNull();
  const [ok, fail, info] = [1, 2, 3].map((i) => Number(match?.[i]));
  const body = out.slice(0, -1);
  expect(body.filter((l) => /^ok /.test(l)).length, `ok count\n${detail(r)}`).toBe(ok);
  expect(body.filter((l) => /^fail /.test(l)).length, `fail count\n${detail(r)}`).toBe(fail);
  expect(body.filter((l) => /^info /.test(l)).length, `info count\n${detail(r)}`).toBe(info);
  return { ok: ok ?? NaN, fail: fail ?? NaN, info: info ?? NaN };
}

/** Checks an error run: exit 2, empty stdout, exactly one stderr line starting `setup-check:`. */
function expectError(r: Result): string {
  expect(r.status, detail(r)).toBe(2);
  expect(r.stdout, `stdout is empty\n${detail(r)}`).toBe("");
  const err = lines(r.stderr);
  expect(err, `exactly one stderr line\n${detail(r)}`).toHaveLength(1);
  expect(err[0], detail(r)).toMatch(/^setup-check:/);
  return err[0] ?? "";
}

const OK_CHECKS = ["ruleset", "secret-scanning", "push-protection", "template", "labels"];

describe("setup-check", () => {
  it("AC-1: every setting matching gives ok for ruleset, secret-scanning, push-protection, template and labels, and exit 0", () => {
    const r = run("all-ok");
    expect(r.status, detail(r)).toBe(0);
    for (const check of OK_CHECKS) expectLine(r, "ok", check);
    expect(
      lines(r.stdout).filter((l) => /^fail /.test(l)),
      detail(r),
    ).toEqual([]);
    const counts = summary(r);
    expect(counts.ok, detail(r)).toBe(5);
    expect(counts.fail, detail(r)).toBe(0);
  });

  it("AC-1: extra GitHub parameter keys the file does not set do not fail the ruleset", () => {
    // all-ok's ruleset adds allowed_merge_methods and do_not_enforce_on_create (see the fixtures README).
    const r = run("all-ok");
    expectLine(r, "ok", "ruleset");
  });

  it("AC-2: a UI-made ruleset with only deletion, non_fast_forward and an admin bypass fails, naming pull_request, required_status_checks and the bypass, exit 1", () => {
    const r = run("ui-ruleset");
    expect(r.status, detail(r)).toBe(1);
    const line = expectLine(r, "fail", "ruleset");
    expect(line, "names the missing pull_request rule").toContain("pull_request");
    expect(line, "names the missing required_status_checks rule").toContain(
      "required_status_checks",
    );
    expect(line, "names the bypass").toMatch(/bypass/i);
    for (const check of OK_CHECKS.filter((c) => c !== "ruleset")) expectLine(r, "ok", check);
    expect(summary(r).fail, detail(r)).toBe(1);
  });

  it("AC-3: secret scanning disabled is its own fail line, exit 1", () => {
    const r = run("secret-scanning-off");
    expect(r.status, detail(r)).toBe(1);
    expectLine(r, "fail", "secret-scanning");
    expectLine(r, "ok", "push-protection");
    expect(summary(r).fail, detail(r)).toBe(1);
  });

  it("AC-3: is_template false is its own fail line, exit 1", () => {
    const r = run("not-template");
    expect(r.status, detail(r)).toBe(1);
    expectLine(r, "fail", "template");
    expect(summary(r).fail, detail(r)).toBe(1);
  });

  it("AC-3: no retro label is its own fail line naming retro, exit 1", () => {
    const r = run("no-retro-label");
    expect(r.status, detail(r)).toBe(1);
    expect(expectLine(r, "fail", "labels"), detail(r)).toContain("retro");
    expect(summary(r).fail, detail(r)).toBe(1);
  });

  it("AC-3: all three wrong together give three separate fail lines, exit 1", () => {
    const r = run("all-three-off");
    expect(r.status, detail(r)).toBe(1);
    expectLine(r, "fail", "secret-scanning");
    expectLine(r, "fail", "template");
    expectLine(r, "fail", "labels");
    expectLine(r, "ok", "ruleset");
    expectLine(r, "ok", "push-protection");
    expect(summary(r).fail, detail(r)).toBe(3);
  });

  it("AC-4: two pending statuses in the spec index give one info live-procedures line each, and exit stays 0", () => {
    const r = run("all-ok", { index: "two-pending.md" });
    expect(r.status, detail(r)).toBe(0);
    const info = linesFor(r, "live-procedures");
    expect(info, detail(r)).toHaveLength(2);
    for (const l of info) expect(l, detail(r)).toMatch(/^info live-procedures: \S/);
    expect(
      info.filter((l) => l.includes("beta-layer")),
      detail(r),
    ).toHaveLength(1);
    expect(
      info.filter((l) => l.includes("delta-layer")),
      detail(r),
    ).toHaveLength(1);
    for (const slug of ["alpha-layer", "gamma-layer", "epsilon-layer"]) {
      expect(
        info.some((l) => l.includes(slug)),
        `${slug} is not pending\n${detail(r)}`,
      ).toBe(false);
    }
    expect(summary(r).fail, detail(r)).toBe(0);
  });

  it("AC-4: pending statuses don't turn a failing run's exit 1 into anything else", () => {
    const r = run("not-template", { index: "two-pending.md" });
    expect(r.status, detail(r)).toBe(1);
    expect(linesFor(r, "live-procedures"), detail(r)).toHaveLength(2);
  });

  it("AC-4: a spec index with no pending status gives no info live-procedures line", () => {
    const r = run("all-ok", { index: "none-pending.md" });
    expect(r.status, detail(r)).toBe(0);
    expect(linesFor(r, "live-procedures"), detail(r)).toHaveLength(0);
  });

  it("AC-5: gh not found gives one setup-check: line naming gh, empty stdout, exit 2", () => {
    const line = expectError(run("all-ok", { path: emptyBin }));
    expect(line).toMatch(/\bgh\b/);
  });

  it("AC-5: a 403 on the repo call gives one setup-check: line naming repos/o/r, empty stdout, exit 2", () => {
    const line = expectError(run("forbidden-repo"));
    expect(line).toContain("repos/o/r");
  });

  it("AC-5: a 403 on the rulesets call gives one setup-check: line naming repos/o/r/rulesets, empty stdout, exit 2", () => {
    const line = expectError(run("forbidden-rulesets"));
    expect(line).toContain("repos/o/r/rulesets");
  });

  it("AC-5: a 403 on the branch rules call gives one setup-check: line naming repos/o/r/rules/branches/main, empty stdout, exit 2", () => {
    const line = expectError(run("forbidden-branch-rules"));
    expect(line).toContain("repos/o/r/rules/branches/main");
  });

  it("AC-6: package.json has a setup:check script that runs scripts/setup-check.mjs", () => {
    const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
      scripts?: Record<string, string>;
    };
    const script = pkg.scripts?.["setup:check"];
    expect(script, "root package.json has a setup:check script").toBeTypeOf("string");
    expect(script, "setup:check runs the script").toContain("scripts/setup-check.mjs");
  });

  it("AC-6: AGENTS.md Commands lists pnpm setup:check", () => {
    const commands = sectionText(readFileSync(join(repoRoot, "AGENTS.md"), "utf8"), "Commands");
    expect(commands, "AGENTS.md has a Commands section").not.toBe("");
    expect(
      commands.split("\n").some((l) => l.startsWith("pnpm setup:check")),
      "a line in the Commands block starts with `pnpm setup:check`",
    ).toBe(true);
  });

  it("AC-6: docs/setup.md names pnpm setup:check", () => {
    expect(readFileSync(join(repoRoot, "docs/setup.md"), "utf8")).toContain("pnpm setup:check");
  });

  it("AC-6: the retro skill runs pnpm setup:check in its Steps", () => {
    const skill = readFileSync(join(repoRoot, ".claude/skills/retro/SKILL.md"), "utf8");
    const steps = sectionText(skill, "Steps");
    expect(steps, "retro skill has a Steps section").not.toBe("");
    expect(steps).toContain("pnpm setup:check");
  });

  it("AC-8: a merge queue with auto-merge allowed gives ok auto-merge, exit 0", () => {
    const r = run("queue-auto-merge-on");
    expect(r.status, detail(r)).toBe(0);
    expectLine(r, "ok", "auto-merge");
    expect(summary(r).fail, detail(r)).toBe(0);
  });

  it("AC-8: a merge queue with auto-merge off is its own fail line naming allow_auto_merge, exit 1", () => {
    const r = run("queue-auto-merge-off");
    expect(r.status, detail(r)).toBe(1);
    expect(expectLine(r, "fail", "auto-merge"), detail(r)).toContain("allow_auto_merge");
    for (const check of OK_CHECKS) expectLine(r, "ok", check);
    expect(summary(r).fail, detail(r)).toBe(1);
  });

  it("AC-8: with no merge queue, auto-merge off is one info line and exit stays 0", () => {
    const r = run("no-queue-auto-merge-off");
    expect(r.status, detail(r)).toBe(0);
    expectLine(r, "info", "auto-merge");
    expect(summary(r).fail, detail(r)).toBe(0);
  });

  it("AC-9: docs/setup.md has an Allow auto-merge row with its commands, and says setup:check checks auto-merge", () => {
    const setup = readFileSync(join(repoRoot, "docs/setup.md"), "utf8");
    const row = tableUnder(setup, "Repository settings").find((r) =>
      r.Step?.startsWith("Allow auto-merge"),
    );
    expect(row, "a Repository settings row for Allow auto-merge").toBeDefined();
    expect(row?.["Command (human)"]).toContain(
      "gh api -X PATCH repos/{owner}/{repo} -F allow_auto_merge=true",
    );
    expect(row?.["Verify (anyone)"]).toContain("--jq .allow_auto_merge");
    const checks = setup
      .split("\n")
      .find((l) => l.startsWith("- `pnpm setup:check --no-template` checks"));
    expect(checks, "the setup:check line names auto-merge").toContain("auto-merge");
  });
});
