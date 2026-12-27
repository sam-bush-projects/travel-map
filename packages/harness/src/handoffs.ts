import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseFrontmatter, sectionText, tableUnder } from "./markdown.js";

export const HANDOFF_SECTIONS = ["Plan", "Slices", "Next session"] as const;

export const SLICE_STATES = ["not started", "in progress", "in review", "merged"] as const;

/**
 * Checks a handoff's Slices table against its spec's Slices table: the same
 * slice numbers (when the spec has a table), each state one of SLICE_STATES,
 * at most one `in progress`, and a branch on every `in review` or `merged` row.
 */
function sliceProblems(handoff: string, specText: string): string[] {
  const problems: string[] = [];
  const rows = tableUnder(handoff, "Slices");
  const specRows = tableUnder(specText, "Slices");
  const numbers = (list: Array<Record<string, string>>) =>
    list.map((r) => r["#"] ?? "").sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
  const have = numbers(rows);
  const want = numbers(specRows);
  if (specRows.length > 0 && have.join(",") !== want.join(",")) {
    problems.push(`slice numbers ${have.join(", ")} differ from the spec's ${want.join(", ")}`);
  }
  const states: readonly string[] = SLICE_STATES;
  for (const row of rows) {
    const n = row["#"] ?? "?";
    const state = row["State"] ?? "";
    if (!states.includes(state)) {
      problems.push(`slice ${n}: state "${state}" is not one of ${SLICE_STATES.join(", ")}`);
    } else if ((state === "in review" || state === "merged") && (row["Branch"] ?? "") === "") {
      problems.push(`slice ${n}: ${state} but names no branch`);
    }
  }
  const inProgress = rows.filter((r) => r["State"] === "in progress").length;
  if (inProgress > 1) problems.push(`${inProgress} slices are in progress (at most one)`);
  return problems;
}

/**
 * Checks every `docs/handoffs/*.md` under `root` (not `_template.md`): `spec:`
 * names an existing file, the Plan, Slices and Next session sections exist, and
 * the slice table follows sliceProblems(). A task without a spec (`spec: none`)
 * needs only a Next session section with a filled `Now:` line. A handoff whose
 * spec is `implemented` or `superseded` fails with only the error to delete it.
 * Returns one `handoffs: docs/handoffs/<file>: <problem>` string per problem.
 */
export function checkHandoffs(root: string): string[] {
  const dir = join(root, "docs/handoffs");
  if (!existsSync(dir)) return [];
  const errors: string[] = [];
  const files = readdirSync(dir).filter((f) => f.endsWith(".md") && f !== "_template.md");
  for (const file of files.sort()) {
    const fail = (problem: string) => errors.push(`handoffs: docs/handoffs/${file}: ${problem}`);
    const text = readFileSync(join(dir, file), "utf8");
    const spec = String(parseFrontmatter(text).data.spec ?? "").trim();
    if (spec === "none") {
      if (!/^Now:[ \t]*\S/m.test(sectionText(text, "Next session"))) {
        fail("spec: none needs a Now: line in Next session");
      }
      continue;
    }
    const specPath = join(root, spec);
    const specText = spec !== "" && existsSync(specPath) ? readFileSync(specPath, "utf8") : "";
    const status = String(parseFrontmatter(specText).data.status ?? "");
    if (status === "implemented" || status === "superseded") {
      fail(`spec is ${status}; delete this handoff`);
      continue;
    }
    if (spec === "") fail("frontmatter `spec:` is missing or empty");
    else if (!existsSync(specPath)) fail(`spec file ${spec} does not exist`);
    for (const name of HANDOFF_SECTIONS) {
      if (sectionText(text, name).trim() === "") fail(`missing section "${name}"`);
    }
    for (const problem of sliceProblems(text, specText)) fail(problem);
  }
  return errors;
}
