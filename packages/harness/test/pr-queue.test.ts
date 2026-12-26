import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { repoRoot } from "../src/repo.js";
import * as edits from "./pr-queue-edits.js";
import type { Data, Edit, Obj } from "./pr-queue-edits.js";

const { PR, RULES, RUNS, STATUS, sha, ready } = edits;
const { pr, both, approvals, reviews, check, runPages, required, runs, full, status } = edits;
const { otherBase, fromFork, fromDeletedFork, byBot, noQueue } = edits;
const { CCR, fails, graphqlError, cloud, putFails, headMoves, autoMergeOn, mergeMethod } = edits;
const fixtures = join(import.meta.dirname, "fixtures/pr-queue");
let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "pr-queue-"));
  cpSync(join(repoRoot, "scripts"), join(dir, "scripts"), { recursive: true });
  writeFileSync(
    join(dir, "gh"),
    `#!/bin/sh\nexec '${process.execPath}' '${fixtures}/gh.mjs' "$@"\n`,
  );
  chmodSync(join(dir, "gh"), 0o755);
  for (const args of [
    ["init", "-q"],
    ["remote", "add", "origin", "https://github.com/o/r.git"],
  ])
    spawnSync("git", args, { cwd: dir, env: cleanEnv() });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function run(edit: Edit = () => {}, args = ["7", "--repo", "o/r"]) {
  const data = JSON.parse(ready) as Data;
  edit(data);
  writeFileSync(join(dir, "data.json"), JSON.stringify(data));
  writeFileSync(join(dir, "log"), "");
  const env = {
    ...cleanEnv(),
    PATH: `${dir}${delimiter}${process.env.PATH}`,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    PR_QUEUE_FIXTURE: join(dir, "data.json"),
    PR_QUEUE_LOG: join(dir, "log"),
  };
  const r = spawnSync(process.execPath, ["scripts/pr-queue.mjs", ...args], {
    cwd: dir,
    env,
    encoding: "utf8",
  });
  const calls = readFileSync(join(dir, "log"), "utf8").split("\n").filter(Boolean);
  // A write: anything but `gh api`, GraphQL, a non-GET method, or fields with no method (gh then POSTs).
  const writes = calls.filter((line) => {
    const argv = JSON.parse(line) as string[];
    const method = /"(?:-X|--method)(?:","|=)?(\w+)"/.exec(line)?.[1];
    const body = argv.some((a) => /^(-f|-F|--field|--raw-field|--input)/.test(a));
    return argv[0] !== "api" || argv.includes("graphql") || (method ? method !== "GET" : body);
  });
  const lines = `${r.stdout}${r.stderr}`.split("\n").filter(Boolean);
  return {
    ...r,
    calls,
    writes,
    lines,
    detail: `status ${r.status}\n${r.stdout}${r.stderr}${calls.join("\n")}`,
  };
}

function expectQueued(r: ReturnType<typeof run>) {
  expect(r.status, r.detail).toBe(0);
  const short = /^pr-queue: queued #7 at ([0-9a-f]{7,})\n$/.exec(r.stdout)?.[1];
  expect(short && sha.startsWith(short) && short.length < sha.length, r.detail).toBe(true);
  expect(r.writes, r.detail).toHaveLength(1);
  for (const part of ["graphql", "enablePullRequestAutoMerge", "expectedHeadOid", "PR_node7", sha])
    expect(r.writes[0]).toContain(part);
}

/** The exact write attempts, in order: `graphql`, or the other call's arguments, sorted. */
function expectAttempts(r: ReturnType<typeof run>, ...attempts: string[]) {
  const made = r.writes.map((line) => {
    const argv = JSON.parse(line) as string[];
    return argv.includes("graphql") ? "graphql" : argv.slice(1).sort().join(" ");
  });
  expect(made, r.detail).toEqual(attempts);
}
const put = (method = "squash") =>
  ["-X", "PUT", CCR, "-f", `merge_method=${method}`].sort().join(" ");

function expectRefused(r: ReturnType<typeof run>, ...reasons: RegExp[]) {
  expect(r.status, r.detail).toBe(1);
  expect(r.lines, r.detail).toHaveLength(reasons.length);
  for (const line of r.lines) expect(line).toMatch(/^pr-queue: not queued: /);
  for (const reason of reasons) expect(r.lines.join("\n")).toMatch(reason);
  expect(r.writes, r.detail).toEqual([]);
}

describe("agent-queue", () => {
  it.each([
    ["--repo", ["7", "--repo", "o/r"]],
    ["the origin remote", ["7"]],
  ])("AC-1: queues a ready PR, repository from %s", (_, args) => {
    expectQueued(run(undefined, args));
    const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
      scripts: Obj;
    };
    expect(pkg.scripts["pr:queue"]).toBe("node scripts/pr-queue.mjs");
  });

  it.each<[string, Edit, ...RegExp[]]>([
    ["closed", pr({ state: "closed", mergeable: null }), /closed|not open/i],
    ["a draft", pr({ draft: true }), /draft/i],
    ["from a fork", fromFork, /fork/i],
    ["from a deleted fork", fromDeletedFork, /fork/i],
    ["for another branch", otherBase, /default branch|base|targets/i],
    ["conflicting", pr({ mergeable: false }), /conflict/i],
    ["without a merge queue", noQueue, /merge[ _]queue/i],
    ["unapproved", approvals(1), /approv/i],
    [
      "changes requested later",
      both(approvals(1), reviews("a:APPROVED", "a:CHANGES_REQUESTED")),
      /approv/i,
      /changes requested/i,
    ],
    ["approval dismissed", both(approvals(1), reviews("a:APPROVED", "a:DISMISSED")), /approv/i],
    [
      "approved twice by one person",
      both(approvals(2), reviews("a:APPROVED", "a:APPROVED")),
      /approv/i,
    ],
    [
      "approved, with changes requested by another",
      both(approvals(1), reviews("a:APPROVED", "b:CHANGES_REQUESTED")),
      /changes.*\bb\b/i,
    ],
    ["approved by an outsider", both(approvals(1), reviews("a:APPROVED:NONE")), /approv/i],
    ["a bot's, one approval short", both(byBot, approvals(1), reviews("a:APPROVED")), /approv/i],
    ["a draft that conflicts", pr({ draft: true, mergeable: false }), /draft/i, /conflict/i],
  ])("AC-2: refuses a PR that is %s", (_, edit, ...reasons) =>
    expectRefused(run(edit), ...reasons),
  );

  it.each<[string, Edit]>([
    ["an approval then a comment", both(approvals(1), reviews("a:APPROVED", "a:COMMENTED"))],
    [
      "a bot's PR with the extra approval",
      both(byBot, approvals(1), reviews("a:APPROVED", "b:APPROVED")),
    ],
    ["a bot's PR with 0 approvals required", byBot],
  ])("AC-2: queues with %s", (_, edit) => expectQueued(run(edit)));

  it.each<[string, Edit, RegExp]>([
    ["a running check", runs(check(2, null)), /lint/],
    ["a failed check that is not required", runs(check(2, "failure")), /lint/],
    ["a pending commit status", status("pending", "deploy"), /deploy/],
    ["a failed commit status", status("failure", "deploy"), /deploy/],
    ["an errored commit status", status("error", "deploy"), /deploy/],
    ["a missing required check", runPages([]), /build/],
    ["a required check from another app", runPages([check(1, "success", "build", 9)]), /build/],
    [
      "a failed check on page 2",
      runPages([required, ...full.slice(1)], [check(2, "failure")]),
      /lint/,
    ],
    ["a cancelled check, not replaced", runs(check(2, "cancelled")), /lint/],
    ["a check cancelled after it passed", runs(check(3, "cancelled"), check(2, "success")), /lint/],
    [
      "a cancelled check, another app passed",
      runs(check(3, "success", "lint", 9), check(2, "cancelled")),
      /lint/,
    ],
  ])("AC-3: refuses on %s", (_, edit, name) => expectRefused(run(edit), name));

  it.each<[string, Edit]>([
    ["neutral and skipped checks", runs(check(2, "neutral"), check(3, "skipped", "docs"))],
    ["the required check on page 2", runPages(full, [required])],
    ["the required context as a status", both(runPages([]), status("success", "build"))],
    ...["success", "neutral", "skipped"].map((c): [string, Edit] => [
      `a cancelled run replaced by ${c}`,
      runs(check(3, c), check(2, "cancelled")),
    ]),
  ])("AC-3: queues with %s", (_, edit) => expectQueued(run(edit)));

  it.each<[string, Edit]>([
    ["unknown mergeability", pr({ mergeable: null })],
    ["a response with no base repository", pr({ base: { ref: "main" } })],
    ...[PR, RULES, "repos/o/r/pulls/7/reviews", RUNS, STATUS].map((path): [string, Edit] => [
      `a gh error on ${path}`,
      both(approvals(1), reviews("a:APPROVED"), (d) => void delete d[path]),
    ]),
    ["unknown mergeability, auto-merge on", both(autoMergeOn, pr({ mergeable: null }))],
  ])("AC-4: stops before the write on %s", (_, edit) => {
    const r = run(edit);
    expect(r.status, r.detail).toBe(2);
    expect(r.stderr, r.detail).toMatch(/^pr-queue: .+\n$/);
    expect(r.writes, r.detail).toEqual([]);
  });

  it.each(["SQUASH", "REBASE"])("AC-4: GraphQL refused, queues by ccr/auto_merge (%s)", (m) => {
    const r = run(both(cloud(), mergeMethod(m)));
    expect(r.status, r.detail).toBe(0);
    expect(r.stdout, r.detail).toBe(`pr-queue: queued #7 at ${sha.slice(0, 7)}\n`);
    expectAttempts(r, "graphql", put(m.toLowerCase()));
    expect(
      r.calls.filter((c) => c.includes(`"${PR}"`)),
      r.detail,
    ).toHaveLength(2);
  });

  it.each<[string, Edit]>([
    ["GraphQL refused", cloud()],
    ["GraphQL rejects expectedHeadOid", graphqlError("Head branch was modified.")],
    ["GraphQL rejects it with exit 0", graphqlError("Head branch was modified.", true)],
    ["the PUT fails", putFails("Server Error (HTTP 500)")],
  ])("AC-4: exits 1 when the head commit changed and %s", (name, edit) => {
    // The PUT is only sent if the head still matches just before it, so it moves one read later.
    const r = run(both(edit, headMoves(name === "the PUT fails" ? 3 : 2)));
    expect(r.status, r.detail).toBe(1);
    expect(r.lines, r.detail).toEqual(["pr-queue: not queued: head commit changed while checking"]);
    // Refused GraphQL: the head is read again before the PUT, so none is sent.
    expectAttempts(r, "graphql", ...(name === "the PUT fails" ? [put()] : []));
  });

  const queued = "Pull request is already in the merge queue";
  it.each<[string, Edit, ...string[]]>([
    ["auto-merge is on", autoMergeOn],
    ["GraphQL says it is queued", graphqlError(queued), "graphql"],
    ["GraphQL says so with exit 0", graphqlError(queued, true), "graphql"],
    ["the PUT says it is queued", putFails(`${queued} (HTTP 422)`), "graphql", put()],
  ])("AC-4: exits 0 and changes nothing when %s", (_, edit, ...attempts) => {
    const r = run(edit);
    expect(r.status, r.detail).toBe(0);
    expect(r.stdout, r.detail).toBe("pr-queue: #7 is already queued or set to queue\n");
    expectAttempts(r, ...attempts);
  });

  it("AC-4: a PR that is not ready, with auto-merge on, says a human must turn it off", () => {
    const r = run(both(autoMergeOn, pr({ draft: true })));
    expect(r.status, r.detail).toBe(1);
    expect(r.lines, r.detail).toEqual([
      expect.stringMatching(/^pr-queue: not queued: .*draft/),
      "pr-queue: auto-merge is already on for #7, so GitHub may still queue it: a human must turn it off",
    ]);
    expectAttempts(r);
  });

  it.each<[string, Edit, string, ...string[]]>([
    ["another GraphQL error", graphqlError("Not allowed here"), "Not allowed here", "graphql"],
    ["the same with exit 0", graphqlError("Not allowed here", true), "Not allowed here", "graphql"],
    ["a GraphQL 502", both(cloud(), fails("graphql", "(HTTP 502)")), "502", "graphql"],
    ["a failed PUT", putFails("Server Error (HTTP 500)"), "500", "graphql", put()],
  ])("AC-4: exits 2 on %s", (_, edit, error, ...attempts) => {
    const r = run(edit);
    expect(r.status, r.detail).toBe(2);
    expect(r.stdout, r.detail).toBe("");
    expect(r.stderr, r.detail).toMatch(/^pr-queue: .*PR page.*\n$/i);
    expect(r.stderr, r.detail).toContain(error);
    expectAttempts(r, ...attempts);
  });

  it.each([[""], ["0"], ["abc"], ["7 8"], ["7 --repo"], ["7 --repo x"]])(
    'AC-4: exits 2 on the arguments "%s" without calling gh',
    (args) => {
      const r = run(undefined, args.split(" ").filter(Boolean));
      expect(r.status, r.detail).toBe(2);
      expect(r.stderr, r.detail).toMatch(/^pr-queue: .+\n$/);
      expect(r.calls, r.detail).toEqual([]);
    },
  );
});

describe("review-verdicts", () => {
  const red = check(2, "failure");

  it.each<[string, Edit]>([
    ["success", runs(check(3, "success"), red)],
    ["success, then skipped", runs(check(4, "skipped"), check(3, "success"), red)],
  ])("AC-9: queues with a red run that a newer run replaced with %s", (_, edit) =>
    expectQueued(run(edit)),
  );

  const failed = /"lint" finished as failure/;
  it.each<[string, Edit, ...RegExp[]]>([
    ["is skipped", runs(check(3, "skipped"), red), failed],
    ["is red", runs(check(3, "failure"), red), failed, failed],
    ["has not finished", runs(check(3, null), red), failed, /"lint" has not finished/],
    ["is from another app", runs(check(3, "success", "lint", 9), red), failed],
    ["is another check", runs(check(3, "success", "docs"), red), failed],
    ["is the red one, after a success", runs(check(3, "failure"), check(2, "success")), failed],
  ])("AC-9: refuses when the newer run %s", (_, edit, ...reasons) =>
    expectRefused(run(edit), ...reasons),
  );

  const verdicts = (id: number, conclusion: string | null) =>
    check(id, conclusion, "review-verdicts");
  const dependabot = pr({ user: { login: "dependabot[bot]", type: "Bot" } });
  const onlySkipped = runs(verdicts(2, "skipped"));
  const rerun = /"review-verdicts".*edit.*description/i;

  it.each<[string, Edit]>([
    ["only skipped", onlySkipped],
    ["skipped more than once", runs(verdicts(3, "skipped"), verdicts(2, "skipped"))],
    ["only neutral", runs(verdicts(2, "neutral"))],
    ["cancelled, then skipped", runs(verdicts(3, "skipped"), verdicts(2, "cancelled"))],
    ["only skipped, on another bot's PR", both(byBot, onlySkipped)],
  ])("AC-14: refuses when the review-verdicts runs are %s", (_, edit) =>
    expectRefused(run(edit), rerun),
  );

  it.each<[string, Edit]>([
    ["succeeded, then skipped", runs(verdicts(3, "skipped"), verdicts(2, "success"))],
    ["skipped, then succeeded", runs(verdicts(3, "success"), verdicts(2, "skipped"))],
    ["only skipped, on Dependabot's PR", both(dependabot, onlySkipped)],
    ["absent", runs()],
  ])("AC-14: queues when the review-verdicts runs are %s", (_, edit) => expectQueued(run(edit)));

  it.each<[string, Edit, RegExp]>([
    [
      "red, then skipped",
      runs(verdicts(3, "skipped"), verdicts(2, "failure")),
      /"review-verdicts" finished as failure/,
    ],
    [
      "still running",
      runs(verdicts(3, null), verdicts(2, "skipped")),
      /"review-verdicts" has not finished/,
    ],
    ["cancelled", runs(verdicts(2, "cancelled")), /"review-verdicts" finished as cancelled/],
    [
      "red, on Dependabot's PR",
      both(dependabot, runs(verdicts(2, "failure"))),
      /"review-verdicts" finished as failure/,
    ],
  ])("AC-14: gives one reason when review-verdicts is %s", (_, edit, reason) =>
    expectRefused(run(edit), reason),
  );
});
