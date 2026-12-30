// Weekly retro data: `pnpm retro:collect --since YYYY-MM-DD [--until YYYY-MM-DD]
// [--repo owner/name] [--input <file.json>]`. Read-only. Reads the PRs merged from
// --since to --until (UTC dates, both included), their commits, the check runs on
// those commits and their issue comments through `gh api` (REST), and prints a
// Markdown summary. `--input` reads the same data from a JSON file and never
// calls the network. Node built-ins only, so it runs before `pnpm install`.
// Spec: docs/specs/learning-loop.md; agent commits: docs/specs/agent-commits.md;
// what counts as a hand fix or a red run: docs/specs/retro-collect-accuracy.md;
// --until: docs/specs/retro-collect-week.md.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { TYPE_PREFIX } from "./commit-subject.mjs";
import { isCoreFile } from "./core-lines.mjs";

/**
 * @typedef {{ since: string, until?: string }} Range
 * @typedef {{ number: number, title: string, body?: string | null, merged_at?: string | null }} Pull
 * @typedef {{
 *   sha: string,
 *   parents?: { sha: string }[],
 *   commit: { message: string, author?: { email?: string | null } | null },
 * }} Commit
 * @typedef {{ name?: string, conclusion?: string | null }} CheckRun
 * @typedef {{ user?: { login?: string } | null }} Comment
 * @typedef {{ filename: string, additions?: number, deletions?: number }} PrFile
 * @typedef {{
 *   pulls: Pull[],
 *   commits: Record<string, Commit[]>,
 *   checkRuns: Record<string, CheckRun[]>,
 *   comments: Record<string, Comment[]>,
 *   files: Record<string, PrFile[]>,
 * }} RetroData
 */

const RED = new Set(["failure", "timed_out"]);
const AGENT_COMMIT = [/^Co-Authored-By: Claude/im, /^Claude-Session:/m];
const AGENT_AUTHORS = ["noreply@anthropic.com"];
const BOT_AUTHOR_SUFFIX = "[bot]@users.noreply.github.com";
const FOLLOW_UP = new RegExp(`^(?:${TYPE_PREFIX})?record\\b`, "i");

class RetroError extends Error {}

/**
 * True when the commit's author email is an agent's, or its message has an agent trailer.
 * @param {Commit["commit"] | undefined} commit
 * @returns {boolean}
 */
function isAgentCommit(commit) {
  const email = commit?.author?.email?.toLowerCase();
  if (email && AGENT_AUTHORS.includes(email)) return true;
  return AGENT_COMMIT.some((re) => re.test(commit?.message ?? ""));
}

/**
 * True for a merge commit or a bot's commit: neither an agent's work nor a person's.
 * @param {Commit} entry
 * @returns {boolean}
 */
function isUncounted({ parents, commit }) {
  if ((parents?.length ?? 0) >= 2) return true;
  return commit?.author?.email?.toLowerCase().endsWith(BOT_AUTHOR_SUFFIX) ?? false;
}

/**
 * Parses the command line.
 * @param {string[]} argv
 * @returns {{ since?: string, until?: string, repo?: string, input?: string }}
 */
function parseArgs(argv) {
  /** @type {{ since?: string, until?: string, repo?: string, input?: string }} */
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (!["--since", "--until", "--repo", "--input"].includes(flag ?? "")) {
      throw new RetroError(`unknown argument ${JSON.stringify(flag)}`);
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new RetroError(`${flag} needs a value`);
    }
    args[/** @type {"since" | "until" | "repo" | "input"} */ (flag.slice(2))] = value;
    i++;
  }
  return args;
}

/**
 * Checks that the value of `flag` is a real calendar date written YYYY-MM-DD.
 * @param {"--since" | "--until"} flag
 * @param {string} value
 * @returns {string}
 */
function validateDate(flag, value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new RetroError(`${flag} ${JSON.stringify(value)} is not YYYY-MM-DD`);
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new RetroError(`${flag} ${value} is not a real date`);
  }
  return value;
}

/**
 * The dates asked for: --since is required, --until is optional and not before it.
 * @param {{ since?: string, until?: string }} args
 * @returns {Range}
 */
function validateRange(args) {
  if (args.since === undefined) throw new RetroError("--since YYYY-MM-DD is required");
  const since = validateDate("--since", args.since);
  if (args.until === undefined) return { since };
  const until = validateDate("--until", args.until);
  if (until < since) throw new RetroError(`--until ${until} is before --since ${since}`);
  return { since, until };
}

/**
 * Reads the data from an `--input` JSON file.
 * @param {string} path
 * @returns {RetroData}
 */
function readInput(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    throw new RetroError(`cannot read --input ${path}: ${message(error)}`);
  }
  /** @type {Partial<RetroData>} */
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new RetroError(`--input ${path} is not valid JSON: ${message(error)}`);
  }
  if (data === null || typeof data !== "object" || !Array.isArray(data.pulls)) {
    throw new RetroError(`--input ${path} has no "pulls" array`);
  }
  return {
    pulls: data.pulls,
    commits: data.commits ?? {},
    checkRuns: data.checkRuns ?? {},
    comments: data.comments ?? {},
    files: data.files ?? {},
  };
}

/**
 * The repository to read: --repo, then GITHUB_REPOSITORY, then the origin remote.
 * @param {string | undefined} repo
 * @returns {string}
 */
function resolveRepo(repo) {
  if (repo) return repo;
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  let url = "";
  try {
    url = execFileSync("git", ["remote", "get-url", "origin"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    // Falls through to the error below.
  }
  const match = /github\.com[:/]([^/]+\/[^/]+?)(\.git)?\/?$/.exec(url);
  if (!match?.[1]) {
    throw new RetroError(
      "cannot find the repository: pass --repo owner/name or set GITHUB_REPOSITORY",
    );
  }
  return match[1];
}

/**
 * Calls `gh api` and returns the parsed JSON. `--paginate` with `--slurp` gives
 * an array of pages, which are flattened.
 * @param {string} path
 * @param {boolean} [paginate]
 * @returns {any}
 */
function ghApi(path, paginate = false) {
  const args = ["api", path, ...(paginate ? ["--paginate", "--slurp"] : [])];
  let out;
  try {
    out = execFileSync("gh", args, {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const stderr = String(/** @type {{ stderr?: unknown }} */ (error).stderr ?? "").trim();
    const first = stderr.split(/\r?\n/)[0] || message(error).split(/\r?\n/)[0];
    throw new RetroError(`gh api ${path} failed: ${first}`);
  }
  try {
    const data = JSON.parse(out);
    return paginate && Array.isArray(data) ? data.flat() : data;
  } catch (error) {
    throw new RetroError(`gh api ${path} returned invalid JSON: ${message(error)}`);
  }
}

/**
 * Fetches the data from GitHub for the PRs merged in the range.
 * @param {string} repo
 * @param {Range} range
 * @returns {RetroData}
 */
function fetchData(repo, range) {
  /** @type {Pull[]} */
  const pulls = ghApi(`repos/${repo}/pulls?state=closed&per_page=100`, true).filter(
    (/** @type {Pull} */ pr) => mergedIn(pr, range),
  );
  /** @type {RetroData} */
  const data = { pulls, commits: {}, checkRuns: {}, comments: {}, files: {} };
  for (const pr of pulls) {
    /** @type {Commit[]} */
    const commits = ghApi(`repos/${repo}/pulls/${pr.number}/commits?per_page=100`, true);
    data.commits[pr.number] = commits;
    for (const { sha } of commits) {
      /** @type {{ check_runs: CheckRun[] }[]} */
      const pages = ghApi(`repos/${repo}/commits/${sha}/check-runs?filter=all&per_page=100`, true);
      data.checkRuns[sha] = pages.flatMap((page) => page.check_runs ?? []);
    }
    data.files[pr.number] = fetchFiles(repo, pr.number);
    data.comments[pr.number] = ghApi(
      `repos/${repo}/issues/${pr.number}/comments?per_page=100`,
      true,
    );
  }
  return data;
}

/**
 * The files of a PR, paged with `page=N` until a page has fewer than 100.
 * @param {string} repo
 * @param {number} number
 * @returns {PrFile[]}
 */
function fetchFiles(repo, number) {
  /** @type {PrFile[]} */
  const files = [];
  for (let page = 1; ; page++) {
    /** @type {PrFile[]} */
    const batch = ghApi(`repos/${repo}/pulls/${number}/files?per_page=100&page=${page}`);
    files.push(...batch);
    if (batch.length < 100) return files;
  }
}

/**
 * Core lines of a PR (additions plus deletions of core files), or `?` without file stats.
 * @param {PrFile[] | undefined} files
 */
function coreLines(files) {
  if (!Array.isArray(files) || files.length === 0) return "?";
  let total = 0;
  for (const f of files) {
    if (isCoreFile(f.filename)) total += (f.additions ?? 0) + (f.deletions ?? 0);
  }
  return String(total);
}

/**
 * True when the PR was merged from `since` to `until` (UTC dates, both included).
 * Without `until`, the range has no end.
 * @param {Pull} pr
 * @param {Range} range
 */
function mergedIn(pr, { since, until }) {
  if (typeof pr.merged_at !== "string") return false;
  const day = pr.merged_at.slice(0, 10);
  return day >= since && (until === undefined || day <= until);
}

/**
 * The review rounds from the PR body's `Reviewer (in session):` line: `0` for `not run`, else the
 * highest of `round <n>`, `<n> rounds` and `1 round`, or `?`. HTML comments are stripped first, so
 * the template's placeholder does not count; a comment mark in inline code on one line is text.
 * @param {string | null | undefined} body
 */
function reviewRounds(body) {
  // Inline code starts and ends with the same number of backticks.
  const text = (body ?? "").replace(
    /((?<!`)(`+)(?!`)[^\r\n]*?(?<!`)\2(?!`))|<!--[\s\S]*?-->/g,
    (_, code) => code ?? "",
  );
  const verdict = /^[ \t]*(?:[-*+] +)?Reviewer \(in session\):[ \t]*(.*)/m.exec(text)?.[1] ?? "";
  if (/^not run\b/.test(verdict)) return "0";
  // Only `1` counts before the singular, and not in `slice 1 round 2`, where `round 2` counts.
  const rounds = [...verdict.matchAll(/\bround (\d+)|\b(\d+) rounds\b|\b(1) round\b(?! \d)/g)].map(
    (match) => Number(match[1] ?? match[2] ?? match[3]),
  );
  return rounds.length > 0 ? String(Math.max(...rounds)) : "?";
}

/**
 * Makes text safe for one Markdown table cell.
 * @param {string} text
 */
function cell(text) {
  return text.replace(/\r?\n/g, " ").replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
}

/**
 * Builds the Markdown summary.
 * @param {RetroData} data
 * @param {Range} range
 * @param {string} today
 */
function render(data, range, today) {
  const { since, until } = range;
  const pulls = data.pulls.filter((pr) => mergedIn(pr, range));
  const lines = [`## Retro data: ${since} to ${until ?? today}`, ""];
  if (pulls.length === 0) {
    const span = until === undefined ? `since ${since}` : `from ${since} to ${until}`;
    lines.push(`No PRs merged ${span}.`);
    return lines.join("\n");
  }

  const totals = { agent: 0, human: 0, runs: 0, red: 0, bots: 0, flagged: 0 };
  const rows = pulls.map((pr) => {
    const commits = data.commits[pr.number] ?? [];
    let agent = 0;
    let human = 0;
    let humanFix = false;
    for (const entry of commits) {
      if (isUncounted(entry)) continue;
      if (isAgentCommit(entry.commit)) agent++;
      else {
        human++;
        if (agent > 0) humanFix = true;
      }
    }
    const runs = commits.flatMap(({ sha }) => data.checkRuns[sha] ?? []);
    const red = runs.filter((r) => RED.has(r.conclusion ?? "")).length;
    const bots = (data.comments[pr.number] ?? []).filter((c) =>
      (c.user?.login ?? "").endsWith("[bot]"),
    ).length;
    const flags = [
      ...(humanFix ? ["human fix"] : []),
      ...(red > 0 ? ["red CI"] : []),
      ...(FOLLOW_UP.test(pr.title ?? "") ? ["follow-up"] : []),
    ];

    totals.agent += agent;
    totals.human += human;
    totals.runs += runs.length;
    totals.red += red;
    totals.bots += bots;
    if (flags.length > 0) totals.flagged++;

    const values = [
      `#${pr.number}`,
      cell(pr.title ?? ""),
      agent,
      human,
      runs.length,
      red,
      reviewRounds(pr.body),
      bots,
      coreLines(data.files[pr.number]),
      flags.join(", "),
    ];
    return `| ${values.join(" | ")} |`;
  });

  lines.push(
    `Totals: ${pulls.length} PRs, ${totals.agent} agent commits, ${totals.human} human commits, ` +
      `${totals.runs} CI runs, ${totals.red} red runs, ${totals.bots} bot comments, ${totals.flagged} flagged.`,
    "",
    "| PR | Title | Agent commits | Human commits | CI runs | Red runs | Review rounds | Bot comments | Core lines | Flag |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows,
  );
  return lines.join("\n");
}

/**
 * The message of an unknown thrown value.
 * @param {unknown} error
 */
function message(error) {
  return error instanceof Error ? error.message : String(error);
}

try {
  const args = parseArgs(process.argv.slice(2));
  const range = validateRange(args);
  const data = args.input ? readInput(args.input) : fetchData(resolveRepo(args.repo), range);
  const today = new Date().toISOString().slice(0, 10);
  console.log(render(data, range, today));
} catch (error) {
  const text = error instanceof RetroError ? error.message : `unexpected error: ${message(error)}`;
  console.error(`retro-collect: ${text.split(/\r?\n/)[0]}`);
  process.exit(1);
}
