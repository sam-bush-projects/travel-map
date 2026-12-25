import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { readLimit } from "../../../scripts/core-lines.mjs";
import { parseFrontmatter, sectionText, tableUnder } from "./markdown.js";

export const SPEC_STATUSES = ["draft", "approved", "implemented", "superseded"] as const;

const NOT_SPECS = new Set(["README.md", "_template.md"]);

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

  const files = readdirSync(specsDir).filter((f) => f.endsWith(".md") && !NOT_SPECS.has(f));
  for (const file of files.sort()) {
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
  "fast-feedback",
  "test-pyramid",
  "subagents",
  "skills",
  "hooks",
  "mcp",
  "pr-loop",
  "guardrails",
  "learning-loop",
  "setup-check",
] as const;

// Core lines per slice: 400, Acceptance criteria per slice: 5 (AGENTS.md Limits; the checker reads them from there).
function budget(agentsMd: string, limit: string): number {
  return readLimit(agentsMd, limit);
}

/**
 * Checks each spec's `## Slices` table: every live criterion in exactly one
 * slice, no unknown criteria, each slice within the AGENTS.md Limits budgets,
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
  const legacy = new Set<string>(LEGACY_UNSLICED);
  const errors: string[] = [];
  const files = readdirSync(specsDir).filter((f) => f.endsWith(".md") && !NOT_SPECS.has(f));
  for (const file of files.sort()) {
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
