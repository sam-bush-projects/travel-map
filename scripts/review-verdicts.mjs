// Says whether this branch needs a security review: `pnpm review:verdicts [--base <ref>]`.
// With --check (no --base), judges the verdict lines of the PR description in PR_BODY instead:
// exit 0 if they pass, else exit 1 with one `review-verdicts:` line per problem.
// Compares HEAD (committed work only) with its merge base with the base (default origin/main).
// A renamed file counts under both names. The globs come from `.github/security-paths.txt`: those
// of HEAD, of the merge base and of the merge base with origin/main together, so a branch can't
// drop one to avoid its own review, whatever --base is.
// Without --check, prints one line, exit 0. In both modes an error is one `review-verdicts:` line
// on stderr, exit 2.
import { spawnSync } from "node:child_process";
import { verdictProblems } from "./pr-verdicts.mjs";
import { LIST, parsePatterns, sensitivePaths } from "./security-paths.mjs";

/**
 * Prints one error line and exits 2.
 * @param {string} reason
 * @returns {never}
 */
function fail(reason) {
  process.stderr.write(`review-verdicts: ${reason}\n`);
  process.exit(2);
}

/**
 * Runs git in the current directory; its stderr is captured, never passed through.
 * @param {string[]} args
 * @returns {string}
 */
function git(...args) {
  const r = spawnSync("git", args, { encoding: "utf8", stdio: "pipe" });
  if (r.error) fail(`git ${args[0]}: ${r.error.message}`);
  if (r.status !== 0) {
    fail(`git ${args[0]} failed: ${r.stderr.trim().split("\n")[0] || `exit ${r.status}`}`);
  }
  return r.stdout;
}

/**
 * The globs in the list at a commit; none if the commit has no list.
 * @param {string} commit
 * @returns {string[]}
 */
function patternsAt(commit) {
  const found = git("ls-tree", "--full-tree", "--name-only", commit, LIST);
  return found === "" ? [] : parsePatterns(git("show", `${commit}:${LIST}`));
}

const MAIN = "origin/main";
/** @type {string | undefined} */
let given;
let check = false;
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--base" && args[i + 1] !== undefined) given = args[++i];
  else if (arg === "--check") check = true;
  else
    fail(
      `unknown argument ${JSON.stringify(arg)} (usage: review-verdicts [--base <ref> | --check])`,
    );
}
// The check judges the whole PR: a later base would hide sensitive paths.
if (check && given !== undefined) fail("--check takes no --base");
const base = given ?? MAIN;
const body = process.env.PR_BODY;
if (check && body === undefined)
  fail("PR_BODY is not set; --check reads the PR description from it");
if (base === "" || base.startsWith("-")) fail(`bad base ref ${JSON.stringify(base)}`);

const from = git("merge-base", base, "HEAD").trim();
const own = patternsAt("HEAD");
if (own.length === 0) fail(`${LIST} is missing or has no paths in HEAD`);
const changed = git("diff", "--name-only", "--no-renames", "-z", from, "HEAD").split("\0");
const globs = [...own, ...patternsAt(from)];
if (base !== MAIN) globs.push(...patternsAt(git("merge-base", MAIN, "HEAD").trim()));
// A file name may hold a newline; each output line stays one line.
const paths = sensitivePaths(changed, globs).map((path) => path.replace(/\p{Cc}/gu, "?"));
if (check) {
  const problems = verdictProblems(body ?? "", changed.filter(Boolean), paths);
  for (const problem of problems) process.stdout.write(`review-verdicts: ${problem}\n`);
  // Not process.exit(), which can cut off piped output.
  process.exitCode = problems.length > 0 ? 1 : 0;
} else {
  const verdict = paths.length > 0 ? `required: ${paths.join(", ")}` : "not needed";
  process.stdout.write(`review-verdicts: security review ${verdict}\n`);
}
