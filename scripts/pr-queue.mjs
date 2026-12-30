// Adds a ready PR to the merge queue: `pnpm pr:queue <n> [--repo owner/name]`.
// The only way an agent queues a PR (docs/specs/agent-queue.md). It reads GitHub through `gh api`
// and, only if the PR meets every condition, turns on auto-merge for the head commit it checked:
// through GraphQL or, where a cloud session refuses that, `ccr/auto_merge`.
// Exit 0: queued, or already queued or set to queue. Exit 1: one `pr-queue: not queued:` line per
// failed condition or for a changed head commit. Exit 2: bad arguments, a `gh` error or unknown
// mergeability (one `pr-queue:` line on stderr). Node built-ins only.
import { execFileSync, spawnSync } from "node:child_process";

const PAGE = 100;
/** Conclusions of a finished check run that do not block. */
const PASSED = new Set(["success", "neutral", "skipped"]);
/** Review states that replace a reviewer's earlier one; COMMENTED changes nothing. */
const DECISIONS = new Set(["APPROVED", "CHANGES_REQUESTED", "DISMISSED"]);
/** Reviewers whose reviews count. Anyone can review a PR in a public repository. */
const REVIEWERS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const MUTATION = `mutation($id: ID!, $oid: GitObjectID!) {
  enablePullRequestAutoMerge(input: { pullRequestId: $id, expectedHeadOid: $oid }) {
    pullRequest { number }
  }
}`;

/**
 * Prints one error line and exits 2.
 * @param {string} reason
 * @returns {never}
 */
function fail(reason) {
  process.stderr.write(`pr-queue: ${reason.replace(/\s+/g, " ").trim()}\n`);
  process.exit(2);
}

// An unexpected response shape is an error like any other: nothing is queued.
process.on("uncaughtException", (error) => fail(`unexpected error: ${error.message}`));

/**
 * Runs `gh api`. `error` is set when the call failed, GraphQL `errors` included.
 * @param {string[]} args
 */
function gh(args) {
  const r = spawnSync("gh", ["api", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  /** @type {any} */
  let body;
  try {
    body = JSON.parse(r.stdout);
  } catch {
    // Reported through `error`.
  }
  let error = body?.errors?.[0]?.message;
  if (r.status !== 0) error ??= r.error?.message ?? r.stderr;
  else if (body === undefined) error = "the response is not JSON";
  return { body, error, status: r.status, stderr: r.stderr };
}

/**
 * A read: any error ends the script.
 * @param {string[]} args
 * @returns {any}
 */
function api(args) {
  const { body, error } = gh(args);
  if (error !== undefined) fail(`gh api ${args[0]} failed: ${error}`);
  return body;
}

/**
 * Every item of a list, page by page until a short one. Not `--paginate`, which can stop early in
 * cloud sessions.
 * @param {string} path
 * @param {string} [field] the list's key, when the response is an object
 * @returns {any[]}
 */
function list(path, field) {
  const items = [];
  for (let page = 1; ; page++) {
    const body = api([`${path}?per_page=${PAGE}&page=${page}`]);
    const found = field ? body?.[field] : body;
    if (!Array.isArray(found)) fail(`gh api ${path} did not return a list`);
    items.push(...found);
    if (found.length < PAGE) return items;
  }
}

/**
 * The approvals the branch rules require for this PR.
 * @param {any} pr
 * @param {any[]} rules
 * @returns {number}
 */
function approvalsRequired(pr, rules) {
  const params = rules.filter((r) => r.type === "pull_request").map((r) => r.parameters);
  const count = Math.max(0, ...params.map((p) => p.required_approving_review_count ?? 0));
  // GitHub ignores the extra approval when none is required.
  const extra = params.some((p) => p.require_extra_approval_for_unattributed_changes);
  return count > 0 && extra && pr.user.type === "Bot" ? count + 1 : count;
}

/**
 * Check runs and commit statuses that have not passed, required checks that are missing, and a
 * `review-verdicts` check that never succeeded.
 * @param {any} pr
 * @param {any[]} rules
 * @param {any[]} runs
 * @param {any[]} statuses
 * @returns {string[]}
 */
function checkReasons(pr, rules, runs, statuses) {
  // A red run does not block once a newer run of the same check by the same app succeeded, so an
  // edited PR description can clear `review-verdicts`. A cancelled run judged nothing (stopped by
  // hand, or more than 100 `pr-conflicts` runs were waiting), so any newer passing one will do.
  const replaced = (/** @type {any} */ run) =>
    runs.some(
      (other) =>
        other.id > run.id &&
        other.name === run.name &&
        other.app?.id === run.app?.id &&
        (other.conclusion === "success" ||
          (run.conclusion === "cancelled" && PASSED.has(other.conclusion))),
    );
  const blocks = (/** @type {any} */ run) =>
    run.status !== "completed" || (!PASSED.has(run.conclusion) && !replaced(run));
  const reasons = [];
  for (const run of runs) {
    if (run.status !== "completed") reasons.push(`check "${run.name}" has not finished`);
    else if (blocks(run)) reasons.push(`check "${run.name}" finished as ${run.conclusion}`);
  }
  // A skipped `review-verdicts` run read no verdict line. The workflow always skips Dependabot; a
  // red or running run already has its line above.
  const verdicts = runs.filter((run) => run.name === "review-verdicts");
  const unjudged = verdicts.every((run) => run.conclusion !== "success" && !blocks(run));
  if (verdicts.length && unjudged && pr.user.login !== "dependabot[bot]") {
    reasons.push(
      'check "review-verdicts" never succeeded on this commit: edit the PR description to run it again',
    );
  }
  for (const { context, state } of statuses) {
    if (state !== "success") reasons.push(`commit status "${context}" is ${state}`);
  }
  const required = rules
    .filter((r) => r.type === "required_status_checks")
    .flatMap((r) => r.parameters.required_status_checks);
  for (const { context, integration_id: app } of required) {
    const ran = runs.some((r) => r.name === context && (app == null || r.app?.id === app));
    if (!ran && !statuses.some((s) => s.context === context)) {
      reasons.push(`required check "${context}" is missing`);
    }
  }
  return reasons;
}

/**
 * Why the PR may not be queued; empty when it is ready.
 * @param {{ pr: any, rules: any[], reviews: any[], runs: any[], statuses: any[] }} data
 * @returns {string[]}
 */
function notReadyReasons({ pr, rules, reviews, runs, statuses }) {
  const reasons = [];
  if (pr.state !== "open") reasons.push("the PR is closed");
  if (pr.draft) reasons.push("the PR is a draft");
  // `head.repo` is null when the fork was deleted.
  if (pr.head.repo?.full_name !== pr.base.repo.full_name) reasons.push("the PR is from a fork");
  if (pr.base.ref !== pr.base.repo.default_branch) {
    reasons.push(`the PR targets ${pr.base.ref}, not the default branch`);
  }
  if (!rules.some((r) => r.type === "merge_queue")) {
    reasons.push("the default branch has no merge_queue rule");
  }
  if (pr.state === "open" && pr.mergeable === false) {
    reasons.push("the PR has a conflict with its base");
  }
  const required = approvalsRequired(pr, rules);
  if (required > 0) {
    /** Each reviewer's latest decision; GitHub lists reviews oldest first. */
    const latest = new Map(
      reviews
        .filter((r) => DECISIONS.has(r.state) && REVIEWERS.has(r.author_association))
        .map((r) => [r.user?.login, r.state]),
    );
    const by = (/** @type {string} */ state) =>
      [...latest.keys()].filter((k) => latest.get(k) === state);
    const approved = by("APPROVED").length;
    if (approved < required) reasons.push(`${approved} of ${required} required approving reviews`);
    const blocking = by("CHANGES_REQUESTED");
    if (blocking.length) reasons.push(`changes requested by ${blocking.join(", ")}`);
  }
  return [...reasons, ...checkReasons(pr, rules, runs, statuses)];
}

/**
 * The repository: --repo, then the origin remote.
 * @param {string | undefined} repo
 * @returns {string}
 */
function resolveRepo(repo) {
  if (repo !== undefined) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) fail(`--repo ${JSON.stringify(repo)} is not owner/name`);
    return repo;
  }
  let url = "";
  try {
    url = execFileSync("git", ["remote", "get-url", "origin"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    // Falls through to the error below.
  }
  const match = /github\.com[:/]([\w.-]+\/[\w.-]+?)(\.git)?\/?$/.exec(url);
  return match?.[1] ?? fail("cannot find the repository: pass --repo owner/name");
}

const [number = "", flag, value, ...rest] = process.argv.slice(2);
if (!/^[1-9]\d*$/.test(number) || rest.length || (flag && (flag !== "--repo" || !value))) {
  fail("usage: pr-queue <n> [--repo owner/name]");
}
const repo = `repos/${resolveRepo(value)}`;
const readPr = () => api([`${repo}/pulls/${number}`]);

const pr = readPr();
const branch = pr.base.repo.default_branch.split("/").map(encodeURIComponent).join("/");
const rules = list(`${repo}/rules/branches/${branch}`);
const reasons = notReadyReasons({
  pr,
  rules,
  reviews: approvalsRequired(pr, rules) ? list(`${repo}/pulls/${number}/reviews`) : [],
  runs: list(`${repo}/commits/${pr.head.sha}/check-runs`, "check_runs"),
  statuses: list(`${repo}/commits/${pr.head.sha}/status`, "statuses"),
});

/**
 * Prints one result line and ends the script.
 * @param {string} line
 * @param {number} [code]
 * @returns {never}
 */
function done(line, code = 0) {
  process.stdout.write(`pr-queue: ${line}\n`);
  process.exit(code);
}

/** Ends the script if the head commit is no longer the one checked. */
function checkHead() {
  if (readPr().head.sha !== pr.head.sha) done("not queued: head commit changed while checking", 1);
}

if (reasons.length) {
  for (const reason of reasons) process.stdout.write(`pr-queue: not queued: ${reason}\n`);
  if (pr.auto_merge) {
    done(
      `auto-merge is already on for #${number}, so GitHub may still queue it: a human must turn it off`,
      1,
    );
  }
  process.exit(1);
}
if (pr.mergeable !== true)
  fail("GitHub has not worked out yet whether the PR conflicts; try again");
const already = `#${number} is already queued or set to queue`;
if (pr.auto_merge) done(already);

// No mergeMethod: the queue sets it.
const query = `query=${MUTATION}`;
let sent = gh(["graphql", "-f", query, "-f", `id=${pr.node_id}`, "-f", `oid=${pr.head.sha}`]);
// Cloud sessions refuse GraphQL. Only that refusal falls back: after a timeout or a 5xx, the first
// call may have worked. This route takes no head commit, so it is read again first.
if (sent.status !== 0 && sent.stderr.includes("(HTTP 403)")) {
  checkHead();
  const method = rules.find((r) => r.type === "merge_queue").parameters.merge_method.toLowerCase();
  const path = `${repo}/pulls/${number}/ccr/auto_merge`;
  sent = gh(["-X", "PUT", path, "-f", `merge_method=${method}`]);
}
if (sent.error !== undefined) {
  if (/already\b.*\bqueue/i.test(sent.error)) done(already);
  checkHead();
  fail(`queueing #${number} failed, check the PR page: ${sent.error}`);
}
done(`queued #${number} at ${pr.head.sha.slice(0, 7)}`);
