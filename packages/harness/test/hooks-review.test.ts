import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import {
  decision,
  loadReviewFixtures,
  makeGitRepo,
  preToolUse,
  runHook,
  stdoutJson,
  type ReviewCase,
} from "./hooks-helpers.js";

const fixtures = loadReviewFixtures();

/** Every push form the spec lists under AC-6, with its verdict. */
const SPEC_CASES: Array<[command: string, verdict: "allow" | "deny", from?: "parent"]> = [
  ["git push", "allow"],
  ["git push origin HEAD:x", "allow"],
  ["git push origin feature:x", "allow"],
  ["git push -u origin x", "deny"],
  ["git -C repo push origin x", "deny", "parent"],
  ["pnpm check && git push origin feature", "allow"],
  ['echo "git push origin x"', "allow"],
  ["git push origin :x", "allow"],
  ["git push origin --delete x", "allow"],
  ["git push -d origin x", "allow"],
  ["git push --all origin", "deny"],
  ["git push --mirror origin", "deny"],
  ["git push --tags origin", "deny"],
  ["git push origin nosuch", "deny"],
];

const reviewTitle = (c: ReviewCase) =>
  `${c.tool_input.command}${c.from === "parent" ? " (from the parent dir)" : ""}`;

const TRANSCRIPT = join(import.meta.dirname, "fixtures/hooks/review-transcript.jsonl");

const PASSING =
  "## Review\n\n### Blocking\n\n- None\n\n### Should-fix\n\n- None\n\n### Status\n\ncomplete\n";
const BLOCKING = "## Review\n\n### Blocking\n\n- src/a.ts:1 a real bug\n\n### Status\n\ncomplete\n";
const PARTIAL = "## Review\n\n### Blocking\n\n- None\n\n### Status\n\npartial (hit maxTurns)\n";

describe("pre-push-review", () => {
  const tmpDirs: string[] = [];
  afterEach(() => {
    for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** A temp git repo on branch `feature` with one committed file and reviews ignored. */
  const makeRepo = () => makeGitRepo(tmpDirs);

  const env = (dir: string): NodeJS.ProcessEnv => {
    const e: NodeJS.ProcessEnv = { ...cleanEnv(), CLAUDE_PROJECT_DIR: dir };
    delete e.AI_BOOTSTRAP_HOOKS;
    delete e.AI_BOOTSTRAP_REVIEW_GATE;
    return e;
  };

  const push = (dir: string, command = "git push origin feature") =>
    decision(
      runHook("review-gate", preToolUse({ tool_name: "Bash", tool_input: { command } }, dir), {
        cwd: dir,
        env: env(dir),
      }),
    );

  const record = (dir: string, report: string | undefined, extra: Record<string, unknown> = {}) =>
    runHook(
      "review-record",
      {
        session_id: "test",
        transcript_path: "/dev/null",
        cwd: dir,
        hook_event_name: "SubagentStop",
        agent_type: "reviewer",
        agent_id: "agent-1",
        ...(report === undefined ? {} : { last_assistant_message: report }),
        ...extra,
      },
      { cwd: dir, env: env(dir) },
    );

  const records = (dir: string): string[] => {
    const reviews = join(dir, ".claude/reviews");
    return existsSync(reviews) ? readdirSync(reviews) : [];
  };

  it("AC-1: git push origin feature is denied with no record, naming the short tree hash", () => {
    const { dir, git } = makeRepo();
    expect(records(dir)).toEqual([]);
    const tree = git("rev-parse", "feature^{tree}");

    const result = push(dir);
    expect(result.denied, result.output).toBe(true);
    expect(result.reason).toMatch(/^review-gate: denied: no passing in-session review/);
    expect(result.reason).toContain(tree.slice(0, 7));
  });

  it("AC-2: a passing review records the working tree; the push is allowed after committing exactly those files and after a message-only amend", () => {
    const { dir, git } = makeRepo();
    writeFileSync(join(dir, "a.txt"), "one\ntwo\n");
    writeFileSync(join(dir, "b.txt"), "new file\n");

    const result = record(dir, PASSING);
    expect(result.status, decision(result).output).toBe(0);
    expect(result.stdout.trim()).toBe("");

    const files = records(dir);
    expect(files).toHaveLength(1);
    const data = JSON.parse(
      readFileSync(join(dir, ".claude/reviews", files[0]!), "utf8"),
    ) as Record<string, unknown>;
    expect(files[0]).toBe(`${String(data.tree)}.json`);
    expect(data.head).toBe(git("rev-parse", "HEAD"));
    expect(data.agent_id).toBe("agent-1");
    expect(typeof data.recorded_at).toBe("string");
    expect(Number.isNaN(Date.parse(String(data.recorded_at)))).toBe(false);

    // Not yet committed: the pushed tree is the old one, so the gate still denies.
    expect(push(dir).denied).toBe(true);

    git("add", "a.txt", "b.txt");
    git("commit", "-q", "--no-verify", "-m", "the reviewed change");
    expect(git("rev-parse", "HEAD^{tree}")).toBe(data.tree);
    const allowed = push(dir);
    expect(allowed.denied, allowed.output).toBe(false);
    expect(allowed.output).toContain("status 0");

    git("commit", "-q", "--no-verify", "--amend", "-m", "a better message");
    const again = push(dir);
    expect(again.denied, again.output).toBe(false);
    expect(again.output).toContain("status 0");
  });

  it("AC-3: blocking findings, a partial status and no report write no record and warn with the reason, exit 0", () => {
    const { dir } = makeRepo();
    writeFileSync(join(dir, "a.txt"), "changed\n");
    const cases: Array<[string | undefined, string]> = [
      [BLOCKING, "blocking findings"],
      [PARTIAL, "status partial"],
      [undefined, "no report found"],
    ];
    for (const [report, reason] of cases) {
      const result = record(dir, report);
      expect(result.status, reason).toBe(0);
      const out = stdoutJson(result);
      expect(out?.systemMessage, reason).toContain("review-record: not recorded");
      expect(out?.systemMessage, reason).toContain(reason);
      expect(records(dir), reason).toEqual([]);
    }
  });

  it("AC-8: with no report in last_assistant_message, the last SubagentHandback in the transcript supplies it", () => {
    const { dir } = makeRepo();
    writeFileSync(join(dir, "a.txt"), "changed\n");

    const result = record(dir, "Report delivered through the handback.", {
      agent_transcript_path: TRANSCRIPT,
    });
    expect(result.status, decision(result).output).toBe(0);
    expect(result.stdout.trim()).toBe("");
    expect(records(dir)).toHaveLength(1);
  });

  it("AC-4: after a recorded review, one more commit makes git push origin feature denied", () => {
    // Guard on slice 1 behaviour: records match trees exactly, so this passes before slice 2.
    const { dir, git } = makeRepo();
    writeFileSync(join(dir, "a.txt"), "one\ntwo\n");
    const result = record(dir, PASSING);
    expect(result.status, decision(result).output).toBe(0);
    expect(records(dir)).toHaveLength(1);
    git("add", "a.txt");
    git("commit", "-q", "--no-verify", "-m", "the reviewed change");
    const allowed = push(dir);
    expect(allowed.denied, allowed.output).toBe(false);

    writeFileSync(join(dir, "a.txt"), "one\ntwo\nthree\n");
    git("add", "a.txt");
    git("commit", "-q", "--no-verify", "-m", "one more change");
    const tree = git("rev-parse", "HEAD^{tree}");
    const denied = push(dir);
    expect(denied.denied, denied.output).toBe(true);
    expect(denied.reason).toMatch(/^review-gate: denied: no passing in-session review/);
    expect(denied.reason).toContain(tree.slice(0, 7));
  });

  /**
   * The AC-6 setup: <parent>/repo on `feature`, with a review record for the
   * feature tree written directly, and branch `x` with different, unreviewed
   * content. <parent> is not a git repo.
   */
  function makeFixtureRepo() {
    const parent = mkdtempSync(join(tmpdir(), "review-parent-"));
    tmpDirs.push(parent);
    const { dir, git } = makeGitRepo(tmpDirs, join(parent, "repo"));
    git("switch", "-q", "-c", "x");
    writeFileSync(join(dir, "a.txt"), "unreviewed\n");
    git("add", "a.txt");
    git("commit", "-q", "--no-verify", "-m", "unreviewed change");
    git("switch", "-q", "feature");
    const tree = git("rev-parse", "feature^{tree}");
    expect(git("rev-parse", "x^{tree}")).not.toBe(tree);
    mkdirSync(join(dir, ".claude/reviews"), { recursive: true });
    writeFileSync(
      join(dir, ".claude/reviews", `${tree}.json`),
      JSON.stringify({
        tree,
        head: git("rev-parse", "HEAD"),
        agent_id: "agent-1",
        recorded_at: new Date().toISOString(),
      }),
    );
    expect(git("status", "--porcelain")).toBe("");
    return { parent, dir };
  }

  /** Runs one review.json case through run.sh, with cwd set as the case says. */
  function runCase(c: ReviewCase) {
    const { parent, dir } = makeFixtureRepo();
    const cwd = c.from === "parent" ? parent : dir;
    return decision(runHook("review-gate", preToolUse(c, cwd), { cwd, env: env(dir) }));
  }

  it("AC-6: review.json has every push form the spec lists", () => {
    for (const [command, verdict, from] of SPEC_CASES) {
      const cases = verdict === "allow" ? fixtures.allow : fixtures.deny;
      const found = cases.some(
        (c) =>
          c.tool_name === "Bash" &&
          c.tool_input.command === command &&
          (c.from ?? "repo") === (from ?? "repo"),
      );
      expect(found, `${verdict}: ${command}${from ? ` from ${from}` : ""}`).toBe(true);
    }
    for (const c of fixtures.deny) expect(c.reason, reviewTitle(c)).toBeTypeOf("string");
    for (const flag of ["--all", "--mirror", "--tags"]) {
      const c = fixtures.deny.find((d) => d.tool_input.command.includes(flag));
      expect(c?.reason, flag).toBe("push one branch");
    }
    expect(
      fixtures.deny.find((d) => d.tool_input.command === "git push origin nosuch")?.reason,
    ).toBe("could not check");
  });

  it.each(fixtures.allow.map((c) => [reviewTitle(c), c] as const))(
    "AC-6: %s gives its listed verdict (allow)",
    (_title, c) => {
      const result = runCase(c);
      expect(result.denied, result.output).toBe(false);
      expect(result.output).toContain("status 0");
      expect(result.reason).toBe("");
    },
  );

  it.each(fixtures.deny.map((c) => [reviewTitle(c), c] as const))(
    "AC-6: %s gives its listed verdict (deny)",
    (_title, c) => {
      const result = runCase(c);
      expect(result.denied, result.output).toBe(true);
      expect(result.reason).toMatch(/^review-gate: denied/);
      expect(result.reason).toContain(c.reason);
    },
  );
});

describe("merge-main-before-push", () => {
  const tmpDirs: string[] = [];
  afterEach(() => {
    for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  const env = (dir: string): NodeJS.ProcessEnv => {
    const e: NodeJS.ProcessEnv = { ...cleanEnv(), CLAUDE_PROJECT_DIR: dir };
    delete e.AI_BOOTSTRAP_HOOKS;
    delete e.AI_BOOTSTRAP_REVIEW_GATE;
    return e;
  };

  const push = (dir: string, command = "git push origin feature") =>
    decision(
      runHook("review-gate", preToolUse({ tool_name: "Bash", tool_input: { command } }, dir), {
        cwd: dir,
        env: env(dir),
      }),
    );

  /** Runs `review-record` with a passing reviewer report for the repo's working tree. */
  const recordPassing = (dir: string) => {
    const result = runHook(
      "review-record",
      {
        session_id: "test",
        transcript_path: "/dev/null",
        cwd: dir,
        hook_event_name: "SubagentStop",
        agent_type: "reviewer",
        agent_id: "agent-1",
        last_assistant_message: PASSING,
      },
      { cwd: dir, env: env(dir) },
    );
    expect(result.status, decision(result).output).toBe(0);
    expect(result.stdout.trim(), "review-record warned").toBe("");
  };

  const hasRecord = (dir: string, tree: string) =>
    existsSync(join(dir, ".claude/reviews", `${tree}.json`));

  /**
   * A repo where `feature` has its own commit (`b.txt`) and `origin/main` has
   * a commit `feature` lacks (`c.txt`), both on top of the shared baseline.
   * `feature` is checked out and clean.
   */
  function makeBehindRepo() {
    const repo = makeGitRepo(tmpDirs);
    const { dir, git } = repo;
    writeFileSync(join(dir, "b.txt"), "feature work\n");
    git("add", "b.txt");
    git("commit", "-q", "--no-verify", "-m", "feature work");

    git("switch", "-q", "-c", "upstream", "refs/remotes/origin/main");
    writeFileSync(join(dir, "c.txt"), "merged on main\n");
    git("add", "c.txt");
    git("commit", "-q", "--no-verify", "-m", "another PR merged");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    git("switch", "-q", "feature");
    git("branch", "-q", "-D", "upstream");

    // origin/main is not an ancestor of feature.
    const behind = spawnSync("git", ["merge-base", "--is-ancestor", "origin/main", "feature"], {
      cwd: dir,
      env: cleanEnv(),
    });
    expect(behind.status).toBe(1);
    expect(git("status", "--porcelain")).toBe("");
    return repo;
  }

  it("AC-1: a reviewed feature that lacks a commit on origin/main is denied as behind origin/main", () => {
    const { dir, git } = makeBehindRepo();
    recordPassing(dir);
    expect(hasRecord(dir, git("rev-parse", "feature^{tree}"))).toBe(true);

    const result = push(dir);
    expect(result.denied, result.output).toBe(true);
    expect(result.reason).toMatch(/^review-gate: denied: feature is behind origin\/main/);
    expect(result.reason).toContain("git merge --no-edit origin/main");
  });

  it("AC-2: after merging origin/main, the pre-merge record alone is denied as unreviewed; a new review of the merged tree allows the push", () => {
    const { dir, git } = makeBehindRepo();
    recordPassing(dir);
    const before = git("rev-parse", "feature^{tree}");
    expect(push(dir).reason).toMatch(/^review-gate: denied: feature is behind origin\/main/);

    git("merge", "-q", "--no-edit", "origin/main");
    // HEAD is a merge commit: itself plus two parents.
    expect(git("rev-list", "--parents", "-n", "1", "HEAD").split(" ")).toHaveLength(3);
    const merged = git("rev-parse", "feature^{tree}");
    expect(merged).not.toBe(before);

    const stale = push(dir);
    expect(stale.denied, stale.output).toBe(true);
    expect(stale.reason).toMatch(/^review-gate: denied: no passing in-session review/);
    expect(stale.reason).not.toContain("behind origin/main");

    recordPassing(dir);
    expect(hasRecord(dir, merged)).toBe(true);
    const allowed = push(dir);
    expect(allowed.denied, allowed.output).toBe(false);
    expect(allowed.output).toContain("status 0");
    expect(allowed.reason).toBe("");
  });

  it("AC-3: deleting a branch behind origin/main is allowed; with no origin/main ref the push is denied naming origin/main", () => {
    const behind = makeBehindRepo();
    const deleted = push(behind.dir, "git push origin --delete feature");
    expect(deleted.denied, deleted.output).toBe(false);
    expect(deleted.output).toContain("status 0");

    // A reviewed, clean repo with no origin/main: only the missing ref can deny it.
    const { dir, git } = makeGitRepo(tmpDirs);
    git("update-ref", "-d", "refs/remotes/origin/main");
    expect(() => git("rev-parse", "--verify", "-q", "refs/remotes/origin/main")).toThrow();
    recordPassing(dir);
    expect(hasRecord(dir, git("rev-parse", "feature^{tree}"))).toBe(true);

    const result = push(dir);
    expect(result.denied, result.output).toBe(true);
    expect(result.reason).toMatch(/^review-gate: denied/);
    expect(result.reason).toContain("origin/main");
  });
});
