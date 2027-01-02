import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { readLimit } from "../../../scripts/core-lines.mjs";
import { parseFrontmatter, parseTable, sectionText, tableUnder } from "./markdown.js";

export const SPEC_STATUSES = ["draft", "approved", "implemented", "superseded"] as const;

const NOT_SPECS = new Set(["README.md", "_template.md"]);

/** The spec files in `specsDir`, in slug order. */
function specFiles(specsDir: string): string[] {
  return readdirSync(specsDir)
    .filter((f) => f.endsWith(".md") && !NOT_SPECS.has(f))
    .sort();
}

/**
 * Rows in slug order (by code unit) with single spaces around cells, so that two
 * PRs that each add a spec touch different lines. Reads the raw lines, because
 * `tableUnder()` trims cells.
 */
function checkIndexRows(readme: string): string[] {
  const errors: string[] = [];
  let previous = "";
  for (const line of sectionText(readme, "Index").split("\n")) {
    const slug = /^\|\s*\[([^\]]+)\]/.exec(line)?.[1];
    if (slug === undefined) continue;
    if (/^\|\s{2}|\s{2}\||\|\s{2}|\s$/.test(line)) {
      errors.push(`docs/specs/README.md: Index row ${slug} is padded (one space around each cell)`);
    }
    if (slug < previous) {
      errors.push(
        `docs/specs/README.md: Index rows must be in slug order (${slug} before ${previous})`,
      );
    }
    previous = slug;
  }
  return errors;
}

/**
 * Checks that every spec in `specsDir` is listed in the README's Index table,
 * has a known status, that the index status (its first word) matches the
 * frontmatter, and that the Index rows are unpadded and in slug order.
 * Returns one message per problem; empty means consistent.
 */
export function checkSpecIndex(specsDir: string): string[] {
  const readme = readFileSync(join(specsDir, "README.md"), "utf8");
  const errors = checkIndexRows(readme);
  const indexStatus = new Map<string, string>();
  for (const row of tableUnder(readme, "Index")) {
    const slug = /\[([^\]]+)\]/.exec(row.Spec ?? "")?.[1];
    if (slug) indexStatus.set(slug, (row.Status ?? "").split(/\s+/)[0] ?? "");
  }

  for (const file of specFiles(specsDir)) {
    const slug = file.slice(0, -".md".length);
    const status = String(
      parseFrontmatter(readFileSync(join(specsDir, file), "utf8")).data.status ?? "",
    );
    if (!(SPEC_STATUSES as readonly string[]).includes(status)) {
      errors.push(
        `${slug}: unknown status "${status}" (expected one of ${SPEC_STATUSES.join(", ")})`,
      );
    }
    const listed = indexStatus.get(slug);
    if (listed === undefined) {
      errors.push(`${file}: not listed in the Index table of docs/specs/README.md`);
    } else if (listed !== status) {
      errors.push(`${slug}: index says "${listed}" but frontmatter says "${status}"`);
    }
  }
  return errors;
}

/** Specs that existed before slices: exempt by name until they are next changed. */
export const LEGACY_UNSLICED = [
  "harness-foundation",
  "test-pyramid",
  "subagents",
  "skills",
  "hooks",
  "mcp",
  "pr-loop",
  "guardrails",
  "learning-loop",
] as const;

// Core lines per slice: 400, Core lines per slice, light route: 200, Acceptance criteria per slice: 5
// (AGENTS.md Limits; the checker reads them from there).
function budget(agentsMd: string, limit: string): number {
  return readLimit(agentsMd, limit);
}

/**
 * Checks each spec's `## Slices` table: every live criterion in exactly one
 * slice, no unknown criteria, each slice within the AGENTS.md Limits budgets,
 * a known `Route` (`light` within its own limit; empty or no column is `full`),
 * and slice 1 a walking skeleton. Specs in LEGACY_UNSLICED are skipped.
 */
export function checkSpecSlices(specsDir: string, agentsMd: string): string[] {
  const maxLines = budget(agentsMd, "Core lines per slice");
  const maxCriteria = budget(agentsMd, "Acceptance criteria per slice");
  if (Number.isNaN(maxLines) || Number.isNaN(maxCriteria)) {
    return [
      "AGENTS.md: Limits has no slice budgets (Core lines per slice, Acceptance criteria per slice)",
    ];
  }
  const maxLight = budget(agentsMd, "Core lines per slice, light route");
  const legacy = new Set<string>(LEGACY_UNSLICED);
  const errors: string[] = [];
  for (const file of specFiles(specsDir)) {
    if (legacy.has(file.slice(0, -".md".length))) continue;
    const text = readFileSync(join(specsDir, file), "utf8");
    const slices = tableUnder(text, "Slices");
    if (slices.length === 0) {
      errors.push(`${file}: no Slices table`);
      continue;
    }
    const criteria = sectionText(text, "Acceptance criteria")
      .split("\n")
      .map((l) => /^- \*\*(AC-\d+)\b/.exec(l)?.[1])
      .filter((id): id is string => id !== undefined);
    const seen = new Map<string, number>();
    for (const slice of slices) {
      const n = slice["#"] ?? "?";
      const acs = (slice["ACs"] ?? "").match(/AC-\d+/g) ?? [];
      for (const ac of acs) {
        if (!criteria.includes(ac)) errors.push(`${file}: slice ${n}: unknown criterion ${ac}`);
        else seen.set(ac, (seen.get(ac) ?? 0) + 1);
      }
      if (acs.length > maxCriteria) {
        errors.push(`${file}: slice ${n}: ${acs.length} criteria (budget ${maxCriteria})`);
      }
      const lines = Number.parseInt(slice["Est. core lines"] ?? "", 10);
      if (!(lines <= maxLines)) {
        errors.push(
          `${file}: slice ${n}: ${slice["Est. core lines"]} core lines (budget ${maxLines})`,
        );
      }
      const route = slice["Route"] ?? "";
      if (route === "light") {
        if (Number.isNaN(maxLight)) {
          errors.push(`${file}: slice ${n}: AGENTS.md Limits has no light route limit`);
        } else if (lines > maxLight) {
          errors.push(`${file}: slice ${n}: ${lines} core lines (light route limit ${maxLight})`);
        }
      } else if (route !== "" && route !== "full") {
        errors.push(`${file}: slice ${n}: unknown route "${route}" (light or full)`);
      }
      if (n === "1" && !(slice["What ships"] ?? "").startsWith("Walking skeleton:")) {
        errors.push(`${file}: slice 1: What ships does not start with "Walking skeleton:"`);
      }
    }
    for (const ac of criteria) {
      const count = seen.get(ac) ?? 0;
      if (count === 0) errors.push(`${file}: ${ac} is in no slice`);
      if (count > 1) errors.push(`${file}: ${ac} is in more than one slice`);
    }
  }
  return errors;
}

/** Specs that existed before the evidence check and fail it: exempt by name until next changed. */
export const LEGACY_NO_EVIDENCE = [
  "agent-commits",
  "agent-queue",
  "agent-setup",
  "approval-rules",
  "commit-conventions",
  "conflict-autofix",
  "context-budget",
  "cross-pr-conflicts",
  "guardrails",
  "hooks",
  "learning-loop",
  "mcp",
  "merge-main-before-push",
  "pr-loop",
  "pre-push-review",
  "refactor-step",
  "replay-prototype",
  "review-verdicts",
  "session-per-slice",
  "skills",
  "slice-sizing",
  "subagents",
  "template-sync",
  "test-pyramid",
  "usage-handoff",
  "vertical-slices",
] as const;

const BASIS_LABELS = ["data", "practice", "trend", "judgment"];

/**
 * Each column-0 bullet under Open questions, as its lines up to the next one.
 * Text with no bullet is one question, so that questions in another form don't
 * pass unchecked, unless it says there are none: it starts with "None", or it is
 * plain text with a "None open." line, such as the template's guide text.
 */
function openQuestions(spec: string): string[][] {
  const text = sectionText(spec, "Open questions").trim();
  if (!/^- /m.test(text)) {
    // A list item, heading, table row, default or line that ends in "?" may be a question.
    const asks = /^\s*(?:[-*+]|\d+[.)]|#+|\|)\s|default:|\?\W*$/im.test(text);
    const none = text === "" || /^None\b/.test(text) || (!asks && /^None open\.?\s*$/m.test(text));
    return none ? [] : [text.split("\n")];
  }
  const questions: string[][] = [];
  for (const line of text.split("\n")) {
    if (line.startsWith("- ")) questions.push([line]);
    else questions.at(-1)?.push(line);
  }
  return questions;
}

/** Months since year 0 of the month `month` (`01` to `12`) of `year`. */
const monthIndex = (year: string | undefined, month: string | undefined) =>
  Number(year) * 12 + Number(month) - 1;

/** Months since year 0 of each `YYYY-MM` in `source`, not counting those inside links or code. */
function sourceMonths(source: string): number[] {
  const text = source.replace(/`[^`]*`|https:\/\/\S+/g, "");
  return [...text.matchAll(/\b(\d{4})-(0[1-9]|1[0-2])\b/g)].map((m) => monthIndex(m[1], m[2]));
}

const yearMonth = (months: number) =>
  `${Math.floor(months / 12)}-${String((months % 12) + 1).padStart(2, "0")}`;

/** Problems with one row of an options table. `read` is the month of evidence-date. */
function checkOptionRow(row: Record<string, string>, read: number, maxAge: number): string[] {
  const option = (row.Option ?? "").replaceAll("**", "").replace("(recommended)", "").trim();
  const source = row.Source ?? "";
  const linked = /https:\/\/\S+/.test(source);
  const errors: string[] = [];
  for (const label of (row.Basis ?? "").split(",").map((l) => l.trim())) {
    if (!BASIS_LABELS.includes(label)) {
      errors.push(`row "${option}" has unknown basis "${label}"`);
      continue;
    }
    const dates = label === "trend" ? sourceMonths(source) : [];
    const missing =
      (label === "data" && !/`[^`]+`/.test(source)) ||
      (label === "practice" && !linked) ||
      (label === "trend" && (!linked || dates.length === 0));
    // With no dates this is Infinity, which is never too old.
    const oldest = Math.min(...dates);
    if (missing) errors.push(`row "${option}" (${label}) has no source`);
    else if (read - oldest > maxAge) {
      errors.push(
        `row "${option}" trend source dated ${yearMonth(oldest)} is older than ${maxAge} months before evidence-date`,
      );
    }
  }
  return errors;
}

/**
 * Checks each open question's options table (`docs/evidence.md`): one
 * recommended row, known basis labels, the source each label needs, and trend
 * sources fresh at `evidence-date`. Specs in LEGACY_NO_EVIDENCE are skipped.
 */
export function checkSpecEvidence(specsDir: string, agentsMd: string): string[] {
  // Trend source max age: 12 (months; AGENTS.md Limits; the checker reads it from there).
  const maxAge = budget(agentsMd, "Trend source max age");
  if (Number.isNaN(maxAge)) {
    return ['evidence: AGENTS.md Limits has no "Trend source max age" row'];
  }
  const legacy = new Set<string>(LEGACY_NO_EVIDENCE);
  const errors: string[] = [];
  for (const file of specFiles(specsDir)) {
    const slug = file.slice(0, -".md".length);
    if (legacy.has(slug)) continue;
    const text = readFileSync(join(specsDir, file), "utf8");
    const questions = openQuestions(text);
    if (questions.length === 0) continue;
    const date = String(parseFrontmatter(text).data["evidence-date"] ?? "");
    const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(date);
    if (!match) errors.push(`${slug}: frontmatter has no evidence-date`);
    // With no date there is no age to check.
    const read = match ? monthIndex(match[1], match[2]) : NaN;
    questions.forEach((lines, i) => {
      const question = `${slug}: open question ${i + 1}`;
      const { header, rows } = parseTable(lines);
      if (header.join("|") !== "Option|Basis|Evidence|Source") {
        errors.push(`${question} has no options table`);
        return;
      }
      const recommended = rows.filter((r) => r.Option?.includes("(recommended)")).length;
      if (recommended !== 1) {
        errors.push(`${question} needs exactly one (recommended) row, found ${recommended}`);
      }
      for (const row of rows) {
        for (const problem of checkOptionRow(row, read, maxAge)) {
          errors.push(`${question} ${problem}`);
        }
      }
    });
  }
  return errors;
}

const GOLDEN_LINE = /^- `([^`]+)` — (spec|domain|handler|test|doc)\b/;
const GOLDEN_REQUIRED = ["spec", "domain", "handler", "test"] as const;

/**
 * Checks the `## Golden slice` section of `agentsMd`: every listed path exists
 * under `root`, the spec, domain, handler and test roles are all listed, and the
 * spec passes checkSpecSlices(). Messages start with "golden slice:".
 */
export function checkGoldenSlice(root: string, agentsMd: string): string[] {
  const lines = sectionText(agentsMd, "Golden slice")
    .split("\n")
    .map((l) => GOLDEN_LINE.exec(l.trim()))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ path: m[1]!, role: m[2]! }));
  const errors: string[] = [];
  for (const { path, role } of lines) {
    if (!existsSync(join(root, path)))
      errors.push(`golden slice: ${path} (${role}) does not exist`);
  }
  for (const role of GOLDEN_REQUIRED) {
    if (!lines.some((l) => l.role === role)) errors.push(`golden slice: no ${role} role`);
  }
  for (const { path } of lines.filter((l) => l.role === "spec")) {
    const full = join(root, path);
    if (!existsSync(full)) continue;
    const dir = mkdtempSync(join(tmpdir(), "golden-slice-"));
    try {
      copyFileSync(full, join(dir, basename(path)));
      for (const problem of checkSpecSlices(dir, agentsMd)) errors.push(`golden slice: ${problem}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  return errors;
}
