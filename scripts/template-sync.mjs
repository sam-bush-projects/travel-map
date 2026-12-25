// Template sync: `pnpm template:sync [--repo owner/name] [--ledger <path>] [--input <file.json>] [--open]`.
// Reads the project's sync ledger (default docs/template-sync.md) and lists the
// upstream template's PRs merged on or after its `Since:` date that have no
// ledger row and no `template-sync` issue. `--open` opens one `template-sync`
// issue in the project repository for each of them, oldest first. `--input` reads
// the same data (and an optional `files` object) from a JSON file instead of
// fetching it. Node built-ins only, so it runs before `pnpm install`.
// Spec: docs/specs/template-sync.md.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

/**
 * @typedef {{ number: number, title: string, merged_at?: string | null }} Pull
 * @typedef {{ title: string }} Issue
 * @typedef {{ pulls: Pull[], issues: Issue[], files?: Record<string, string[]> }} SyncData
 * @typedef {{ upstream: string, since: string, rows: Set<number> }} Ledger
 */

const LABEL = "template-sync";
const STATUSES = new Set(["ported", "adapted", "skipped", "pending"]);
const DEFAULT_LEDGER = "docs/template-sync.md";

class SyncError extends Error {}

/**
 * Parses the command line.
 * @param {string[]} argv
 */
function parseArgs(argv) {
  /** @type {{ repo?: string, ledger: string, input?: string, open: boolean }} */
  const args = { ledger: DEFAULT_LEDGER, open: false };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === "--open") {
      args.open = true;
      continue;
    }
    if (flag !== "--repo" && flag !== "--ledger" && flag !== "--input") {
      throw new SyncError(`unknown argument ${JSON.stringify(flag)}`);
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) throw new SyncError(`${flag} needs a value`);
    args[/** @type {"repo" | "ledger" | "input"} */ (flag.slice(2))] = value;
    i++;
  }
  return args;
}

/**
 * True when `text` is a real calendar date written YYYY-MM-DD.
 * @param {string} text
 */
function isDate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/**
 * Parses the ledger: `Upstream:`, `Since:` and the table of template PRs.
 * @param {string} text
 * @param {string} path
 * @returns {Ledger}
 */
function parseLedger(text, path) {
  const upstream = /^Upstream:\s*(\S+)\s*$/m.exec(text)?.[1];
  if (!upstream || !/^[\w.-]+\/[\w.-]+$/.test(upstream)) {
    throw new SyncError(`${path} has no "Upstream: owner/name" line`);
  }
  const since = /^Since:\s*(\S+)\s*$/m.exec(text)?.[1];
  if (!since || !isDate(since)) {
    throw new SyncError(`${path} needs a "Since: YYYY-MM-DD" line with a real date`);
  }
  /** @type {Set<number>} */
  const rows = new Set();
  for (const line of text.split(/\r?\n/)) {
    const cells = line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|");
    const pr = /^#(\d+)$/.exec(cells[0]?.trim() ?? "");
    if (!line.trim().startsWith("|") || !pr) continue;
    const status = cells[1]?.trim() ?? "";
    if (!STATUSES.has(status)) {
      throw new SyncError(
        `${path}: #${pr[1]} has unknown status ${JSON.stringify(status)} (use ${[...STATUSES].join(", ")})`,
      );
    }
    rows.add(Number(pr[1]));
  }
  return { upstream, since, rows };
}

/**
 * The project repository: --repo, then GITHUB_REPOSITORY, then the origin remote.
 * @param {string | undefined} repo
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
    throw new SyncError("cannot find the repository: pass --repo owner/name");
  }
  return match[1];
}

/**
 * Calls `gh` with `args` and returns the parsed JSON output.
 * @param {string[]} args
 * @returns {any}
 */
function gh(args) {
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
    throw new SyncError(`gh ${args.slice(0, 4).join(" ")} failed: ${first}`);
  }
  try {
    return JSON.parse(out);
  } catch (error) {
    throw new SyncError(
      `gh ${args.slice(0, 4).join(" ")} returned invalid JSON: ${message(error)}`,
    );
  }
}

/**
 * Every page of a list endpoint, with `per_page=100&page=N`.
 * @param {string} path a path with a query string
 * @returns {any[]}
 */
function ghPages(path) {
  const items = [];
  for (let page = 1; ; page++) {
    /** @type {any[]} */
    const batch = gh(["api", `${path}&per_page=100&page=${page}`]);
    items.push(...batch);
    if (batch.length < 100) return items;
  }
}

/**
 * Fetches the upstream's closed PRs into its default branch, most recently
 * updated first, stopping at the first page entirely older than `since`; and the
 * project's `template-sync` issues.
 * @param {Ledger} ledger
 * @param {string} repo
 * @returns {SyncData}
 */
function fetchData(ledger, repo) {
  const base = gh(["api", `repos/${ledger.upstream}`]).default_branch;
  /** @type {Pull[]} */
  const pulls = [];
  for (let page = 1; ; page++) {
    /** @type {Array<Pull & { updated_at?: string | null }>} */
    const batch = gh([
      "api",
      `repos/${ledger.upstream}/pulls?state=closed&base=${base}&sort=updated&direction=desc&per_page=100&page=${page}`,
    ]);
    pulls.push(...batch);
    if (batch.length < 100) break;
    // Sorted by update time, newest first, and a merge updates a PR: once a
    // whole page was last updated before `since`, no later page has a PR merged since.
    if (batch.every((pr) => (pr.updated_at ?? "").slice(0, 10) < ledger.since)) break;
  }
  const issues = ghPages(`repos/${repo}/issues?labels=${LABEL}&state=all`);
  return { pulls, issues };
}

/**
 * Reads the data from an `--input` JSON file.
 * @param {string} path
 * @returns {SyncData}
 */
function readInput(path) {
  /** @type {Partial<SyncData>} */
  let data;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new SyncError(`cannot read --input ${path}: ${message(error)}`);
  }
  if (data === null || typeof data !== "object" || !Array.isArray(data.pulls)) {
    throw new SyncError(`--input ${path} has no "pulls" array`);
  }
  return { pulls: data.pulls, issues: data.issues ?? [], files: data.files };
}

/**
 * The template PRs still to port, oldest first.
 * @param {SyncData} data
 * @param {Ledger} ledger
 */
function pending(data, ledger) {
  const suffix = (/** @type {number} */ n) => `(${ledger.upstream}#${n})`;
  const titles = data.issues.map((i) => i.title ?? "");
  return data.pulls
    .filter((pr) => typeof pr.merged_at === "string" && pr.merged_at.slice(0, 10) >= ledger.since)
    .filter((pr) => !ledger.rows.has(pr.number))
    .filter((pr) => !titles.some((t) => t.endsWith(suffix(pr.number))))
    .sort((a, b) => String(a.merged_at).localeCompare(String(b.merged_at)));
}

/**
 * Opens one `template-sync` issue in `repo` for a template PR and prints its URL.
 * @param {Pull} pr
 * @param {Ledger} ledger
 * @param {string} repo
 * @param {string[]} files
 */
function openIssue(pr, ledger, repo, files) {
  const body = [
    `Template PR: https://github.com/${ledger.upstream}/pull/${pr.number}`,
    `Merged: ${String(pr.merged_at).slice(0, 10)}`,
    "",
    "Changed files:",
    ...files.map((f) => `- \`${f}\``),
    "",
    "Port it with the port-template skill.",
  ].join("\n");
  const issue = gh([
    "api",
    "-X",
    "POST",
    `repos/${repo}/issues`,
    "-f",
    `title=Template sync: ${pr.title} (${ledger.upstream}#${pr.number})`,
    "-f",
    `labels[]=${LABEL}`,
    "-f",
    `body=${body}`,
  ]);
  console.log(`opened ${issue.html_url}`);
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
  if (!existsSync(args.ledger)) {
    console.log(`template-sync: no ledger at ${args.ledger}, nothing to do`);
    process.exit(0);
  }
  const ledger = parseLedger(readFileSync(args.ledger, "utf8"), args.ledger);
  // Only --open and the live fetch need the project repository.
  const repo = args.input && !args.repo && !args.open ? "" : resolveRepo(args.repo);
  const data = args.input ? readInput(args.input) : fetchData(ledger, repo);
  const todo = pending(data, ledger);
  if (todo.length === 0) {
    console.log(`template-sync: up to date with ${ledger.upstream}`);
    process.exit(0);
  }
  for (const pr of todo) {
    console.log(
      `- #${pr.number} ${pr.title} (merged ${String(pr.merged_at).slice(0, 10)}): ` +
        `https://github.com/${ledger.upstream}/pull/${pr.number}`,
    );
  }
  if (args.open) {
    for (const pr of todo) {
      const files = args.input
        ? (data.files?.[String(pr.number)] ?? [])
        : ghPages(`repos/${ledger.upstream}/pulls/${pr.number}/files?`).map((f) => f.filename);
      openIssue(pr, ledger, repo, files);
    }
  }
} catch (error) {
  const text = error instanceof SyncError ? error.message : `unexpected error: ${message(error)}`;
  console.error(`template-sync: ${text.split(/\r?\n/)[0]}`);
  process.exit(1);
}
