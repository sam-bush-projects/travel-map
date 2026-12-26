// Human setup check: `pnpm setup:check [--repo owner/name] [--no-template]`.
// Read-only. Compares the repository's GitHub settings with what the harness
// expects: the default-branch ruleset against docs/github/ruleset-main.json,
// secret scanning and push protection, the template flag, the `retro` label, and
// auto-merge where the default branch has a merge queue.
// Prints the ai-review workflow state and the pending live procedures from the
// spec index as info. GitHub is read through `gh api` (REST). Node built-ins
// only, so it runs before `pnpm install`. Exit 0: nothing fails; 1: a check
// fails; 2: an error (no `gh`, not signed in, a 403 or 404), with one
// `setup-check:` line on stderr and nothing on stdout.
// Spec: docs/specs/setup-check.md.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * @typedef {{ type: string, parameters?: Record<string, unknown> }} Rule
 * @typedef {{ actor_id?: number | null, actor_type?: string, bypass_mode?: string }} BypassActor
 * @typedef {{
 *   id: number,
 *   name?: string,
 *   target?: string,
 *   enforcement?: string,
 *   conditions?: { ref_name?: { include?: string[], exclude?: string[] } } | null,
 *   rules?: Rule[],
 *   bypass_actors?: BypassActor[] | null,
 * }} Ruleset
 * @typedef {{
 *   default_branch?: string,
 *   is_template?: boolean,
 *   allow_auto_merge?: boolean,
 *   security_and_analysis?: Record<string, { status?: string } | undefined> | null,
 * }} Repo
 * @typedef {{ kind: "ok" | "fail" | "info", name: string, text?: string }} Line
 */

/** Docs are read relative to this script, not the working directory. */
const ROOT = join(import.meta.dirname, "..");
const RULESET_FILE = join(ROOT, "docs/github/ruleset-main.json");
const SPEC_INDEX = join(ROOT, "docs/specs/README.md");
const REQUIRED_LABELS = ["retro"];

class SetupError extends Error {}

/**
 * Parses the command line.
 * @param {string[]} argv
 * @returns {{ repo?: string, template: boolean }}
 */
function parseArgs(argv) {
  /** @type {{ repo?: string, template: boolean }} */
  const args = { template: true };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === "--no-template") {
      args.template = false;
      continue;
    }
    if (flag !== "--repo") throw new SetupError(`unknown argument ${JSON.stringify(flag)}`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new SetupError(`${flag} needs a value`);
    }
    if (!/^[^/\s]+\/[^/\s]+$/.test(value)) {
      throw new SetupError(`--repo ${JSON.stringify(value)} is not owner/name`);
    }
    args.repo = value;
    i++;
  }
  return args;
}

/**
 * The repository to read: --repo, then the origin remote.
 * @param {string | undefined} repo
 * @returns {string}
 */
function resolveRepo(repo) {
  if (repo) return repo;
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
    throw new SetupError("cannot find the repository: pass --repo owner/name");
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
    if (/** @type {{ code?: unknown }} */ (error).code === "ENOENT") {
      throw new SetupError(`gh not found on PATH (needed for gh api ${path})`);
    }
    const stderr = String(/** @type {{ stderr?: unknown }} */ (error).stderr ?? "").trim();
    const first = stderr.split(/\r?\n/)[0] || message(error).split(/\r?\n/)[0];
    throw new SetupError(`gh api ${path} failed: ${first}`);
  }
  try {
    const data = JSON.parse(out);
    return paginate && Array.isArray(data) && data.every(Array.isArray) ? data.flat() : data;
  } catch (error) {
    throw new SetupError(`gh api ${path} returned invalid JSON: ${message(error)}`);
  }
}

/**
 * Reads and parses a JSON file from the repo.
 * @param {string} path
 * @returns {any}
 */
function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new SetupError(`cannot read ${path}: ${message(error)}`);
  }
}

/**
 * True when `actual` has every key `expected` sets, with equal values. Objects
 * are compared as subsets (GitHub adds default keys); arrays need the same
 * length, element by element.
 * @param {unknown} expected
 * @param {unknown} actual
 * @returns {boolean}
 */
function matchesSubset(expected, actual) {
  if (Array.isArray(expected)) {
    return (
      Array.isArray(actual) &&
      actual.length === expected.length &&
      expected.every((item, i) => matchesSubset(item, actual[i]))
    );
  }
  if (expected !== null && typeof expected === "object") {
    if (actual === null || typeof actual !== "object" || Array.isArray(actual)) return false;
    const act = /** @type {Record<string, unknown>} */ (actual);
    return Object.entries(expected).every(([key, value]) => matchesSubset(value, act[key]));
  }
  return expected === actual;
}

/**
 * True when the ruleset is active, on branches, and includes the default branch.
 * @param {Ruleset} ruleset
 * @param {string} defaultBranch
 */
function targetsDefaultBranch(ruleset, defaultBranch) {
  if (ruleset.enforcement !== "active" || (ruleset.target ?? "branch") !== "branch") return false;
  const include = ruleset.conditions?.ref_name?.include ?? [];
  return include.some((ref) =>
    ["~DEFAULT_BRANCH", "~ALL", defaultBranch, `refs/heads/${defaultBranch}`].includes(ref),
  );
}

/**
 * What differs between a ruleset and the file: missing or differing rule
 * types, and the bypass. Empty when it matches.
 * @param {Ruleset} expected
 * @param {Ruleset} actual
 * @returns {string[]}
 */
function rulesetProblems(expected, actual) {
  const rules = actual.rules ?? [];
  const missing = [];
  const differing = [];
  for (const want of expected.rules ?? []) {
    const have = rules.filter((r) => r.type === want.type);
    if (have.length === 0) missing.push(want.type);
    else if (!have.some((r) => matchesSubset(want.parameters ?? {}, r.parameters ?? {}))) {
      differing.push(want.type);
    }
  }
  const problems = [];
  if (missing.length > 0) problems.push(`missing ${missing.join(", ")}`);
  if (differing.length > 0) problems.push(`different parameters in ${differing.join(", ")}`);
  if ((actual.bypass_actors ?? []).length > 0) {
    problems.push(`bypass actors ${describeBypass(actual.bypass_actors ?? [])}`);
  }
  return problems;
}

/**
 * Short text for a ruleset's bypass actors.
 * @param {BypassActor[]} actors
 */
function describeBypass(actors) {
  return actors
    .map((a) => `${a.actor_type ?? "?"} ${a.actor_id ?? "?"} (${a.bypass_mode ?? "?"})`)
    .join(", ");
}

/**
 * The `ruleset` line, plus an info line for any other default-branch ruleset
 * with a bypass when one matches.
 * @param {string} repo
 * @param {string} defaultBranch
 * @returns {Line[]}
 */
function checkRuleset(repo, defaultBranch) {
  /** @type {Ruleset} */
  const expected = readJson(RULESET_FILE);
  /** @type {Ruleset[]} */
  const summaries = ghApi(`repos/${repo}/rulesets?per_page=100`, true);
  /** @type {Ruleset[]} */
  const rulesets = summaries
    .filter((s) => s.enforcement === "active" && (s.target ?? "branch") === "branch")
    .map((s) => ghApi(`repos/${repo}/rulesets/${s.id}`))
    .filter((r) => targetsDefaultBranch(r, defaultBranch));

  if (rulesets.length === 0) {
    return [{ kind: "fail", name: "ruleset", text: `no active ruleset targets ${defaultBranch}` }];
  }
  const results = rulesets.map((r) => ({ ruleset: r, problems: rulesetProblems(expected, r) }));
  const match = results.find((r) => r.problems.length === 0);
  if (match) {
    /** @type {Line[]} */
    const lines = [{ kind: "ok", name: "ruleset" }];
    for (const { ruleset } of results) {
      if (ruleset !== match.ruleset && (ruleset.bypass_actors ?? []).length > 0) {
        lines.push({
          kind: "info",
          name: "ruleset",
          text: `ruleset ${ruleset.id} (${ruleset.name ?? "?"}) also targets ${defaultBranch} with bypass actors ${describeBypass(ruleset.bypass_actors ?? [])}`,
        });
      }
    }
    return lines;
  }
  const text = results
    .map(
      ({ ruleset, problems }) =>
        `ruleset ${ruleset.id} (${ruleset.name ?? "?"}): ${problems.join("; ")}`,
    )
    .join(" | ");
  return [{ kind: "fail", name: "ruleset", text }];
}

/**
 * The `secret-scanning` and `push-protection` lines.
 * @param {string} repo
 * @param {Repo} data
 * @returns {Line[]}
 */
function checkSecretScanning(repo, data) {
  const sa = data.security_and_analysis;
  if (!sa || typeof sa !== "object") {
    throw new SetupError(
      `gh api repos/${repo} has no security_and_analysis: the token needs administration read`,
    );
  }
  /** @type {[string, string][]} */
  const checks = [
    ["secret-scanning", "secret_scanning"],
    ["push-protection", "secret_scanning_push_protection"],
  ];
  return checks.map(([name, key]) => {
    const status = sa[key]?.status;
    return status === "enabled"
      ? { kind: "ok", name }
      : { kind: "fail", name, text: `${key} is ${status ?? "missing"}, want enabled` };
  });
}

/**
 * The `labels` line.
 * @param {string} repo
 * @returns {Line}
 */
function checkLabels(repo) {
  /** @type {{ name?: string }[]} */
  const labels = ghApi(`repos/${repo}/labels?per_page=100`, true);
  const names = new Set(labels.map((l) => l.name));
  const missing = REQUIRED_LABELS.filter((l) => !names.has(l));
  return missing.length === 0
    ? { kind: "ok", name: "labels" }
    : { kind: "fail", name: "labels", text: `missing label ${missing.join(", ")}` };
}

/**
 * The `auto-merge` line. GitHub refuses `pnpm pr:queue` when the setting is off,
 * even on a branch with a merge queue. With no queue there is nothing to check.
 * @param {string} repo
 * @param {string} defaultBranch
 * @param {Repo} data
 * @returns {Line}
 */
function checkAutoMerge(repo, defaultBranch, data) {
  const name = "auto-merge";
  const branch = defaultBranch.split("/").map(encodeURIComponent).join("/");
  /** @type {Rule[]} */
  const rules = ghApi(`repos/${repo}/rules/branches/${branch}?per_page=100`, true);
  if (!rules.some((r) => r.type === "merge_queue")) {
    return { kind: "info", name, text: `not checked: ${defaultBranch} has no merge queue` };
  }
  return data.allow_auto_merge === true
    ? { kind: "ok", name }
    : {
        kind: "fail",
        name,
        text: `allow_auto_merge is ${data.allow_auto_merge ?? "missing"}, want true: pnpm pr:queue needs it`,
      };
}

/**
 * The `ai-review` info line: the workflow's state.
 * @param {string} repo
 * @returns {Line}
 */
function checkAiReview(repo) {
  /** @type {{ state?: string }} */
  const workflow = ghApi(`repos/${repo}/actions/workflows/ai-review.yml`);
  return {
    kind: "info",
    name: "ai-review",
    text: `workflow ${workflow.state ?? "unknown"} (opt-in)`,
  };
}

/**
 * One `live-procedures` info line per spec index row whose status says `pending`.
 * @returns {Line[]}
 */
function checkLiveProcedures() {
  let text;
  try {
    text = readFileSync(SPEC_INDEX, "utf8");
  } catch (error) {
    throw new SetupError(`cannot read ${SPEC_INDEX}: ${message(error)}`);
  }
  /** @type {Line[]} */
  const lines = [];
  for (const row of text.split(/\r?\n/)) {
    if (!row.trim().startsWith("|")) continue;
    const cells = row
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((c) => c.trim());
    const status = cells.at(-1) ?? "";
    if (!/\bpending\b/.test(status)) continue;
    const slug = /\[([^\]]+)\]/.exec(cells[0] ?? "")?.[1] ?? cells[0] ?? "?";
    lines.push({ kind: "info", name: "live-procedures", text: `${slug}: ${status}` });
  }
  return lines;
}

/**
 * Runs every check. Throws a SetupError on the first error, so no partial
 * output is printed.
 * @param {string} repo
 * @param {boolean} template
 * @returns {Line[]}
 */
function runChecks(repo, template) {
  /** @type {Repo} */
  const data = ghApi(`repos/${repo}`);
  const defaultBranch = data.default_branch ?? "main";
  /** @type {Line[]} */
  const lines = [...checkRuleset(repo, defaultBranch), ...checkSecretScanning(repo, data)];
  if (template) {
    lines.push(
      data.is_template === true
        ? { kind: "ok", name: "template" }
        : { kind: "fail", name: "template", text: "is_template is false, want true" },
    );
  }
  lines.push(
    checkLabels(repo),
    checkAutoMerge(repo, defaultBranch, data),
    checkAiReview(repo),
    ...checkLiveProcedures(),
  );
  return lines;
}

/**
 * Formats the output: one line per check, then the summary.
 * @param {Line[]} lines
 */
function render(lines) {
  const count = (/** @type {Line["kind"]} */ kind) => lines.filter((l) => l.kind === kind).length;
  const body = lines.map((l) =>
    l.kind === "ok" ? `ok ${l.name}` : `${l.kind} ${l.name}: ${oneLine(l.text ?? "")}`,
  );
  body.push(`setup-check: ${count("ok")} ok, ${count("fail")} fail, ${count("info")} info`);
  return body.join("\n");
}

/**
 * Text on one line.
 * @param {string} text
 */
function oneLine(text) {
  return text.replace(/\s*\r?\n\s*/g, " ");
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
  const lines = runChecks(resolveRepo(args.repo), args.template);
  console.log(render(lines));
  process.exitCode = lines.some((l) => l.kind === "fail") ? 1 : 0;
} catch (error) {
  const text = error instanceof SetupError ? error.message : `unexpected error: ${message(error)}`;
  console.error(`setup-check: ${text.split(/\r?\n/)[0]}`);
  process.exit(2);
}
