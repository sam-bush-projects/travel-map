import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { readAgent } from "./agents.js";
import { tableUnder } from "./markdown.js";

const DOC = "docs/models.md";
const AGENTS_DIR = ".claude/agents";
const WORKFLOWS_DIR = ".github/workflows";
const ACTION = "anthropics/claude-code-action@";
/** Aliases only, so the table does not age with each release. */
const MODELS = ["opus", "sonnet", "haiku"];
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

interface Settings {
  model: string;
  effort: string;
}

interface Workflow {
  jobs?: Record<string, { steps?: Array<{ uses?: string; with?: { claude_args?: string } }> }>;
}

const list = (dir: string, extension: RegExp) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => extension.test(f))
        .sort()
    : [];

/** The last value of `flag` in `claude_args`, without quotes. Empty if absent. */
function flagValue(args: string, flag: string): string {
  const matches = [...args.matchAll(new RegExp(`(?:^|\\s)${flag}(?:=|\\s+)(\\S+)`, "g"))];
  return matches.at(-1)?.[1]?.replace(/^["']|["']$/g, "") ?? "";
}

/** `--model` and `--effort` of every step in the workflow that uses the Claude action. */
function claudeSteps(path: string): Settings[] {
  const workflow = parse(readFileSync(path, "utf8")) as Workflow | null;
  return Object.values(workflow?.jobs ?? {})
    .flatMap((job) => job.steps ?? [])
    .filter((step) => step.uses?.startsWith(ACTION))
    .map((step) => {
      const args = String(step.with?.claude_args ?? "");
      return { model: flagValue(args, "--model"), effort: flagValue(args, "--effort") };
    });
}

/**
 * Checks every agent file and Claude workflow under `root` against the Agents
 * table in `docs/models.md` (spec: docs/specs/model-selection.md). Returns one
 * message per problem; empty means they agree.
 */
export function checkModels(root: string): string[] {
  const errors: string[] = [];
  const docPath = join(root, DOC);
  const doc = existsSync(docPath) ? readFileSync(docPath, "utf8") : "";
  if (!/^Checked: \d{4}-\d{2}-\d{2}$/m.test(doc))
    errors.push(`${DOC}: no Checked: YYYY-MM-DD line`);

  const listed = new Set<string>();
  for (const row of tableUnder(doc, "Agents")) {
    const runs = (row["Runs"] ?? "").replaceAll("`", "");
    const expected: Settings = { model: row["Model"] ?? "", effort: row["Effort"] ?? "" };
    const validModel = MODELS.includes(expected.model);
    const validEffort = EFFORTS.includes(expected.effort);
    if (!validModel)
      errors.push(`${DOC}: ${runs}: model "${expected.model}" is not opus, sonnet or haiku`);
    if (!validEffort)
      errors.push(
        `${DOC}: ${runs}: effort "${expected.effort}" is not low, medium, high, xhigh or max`,
      );

    // A workflow row is a path; an agent row is the agent's name.
    const isWorkflow = runs.startsWith(`${WORKFLOWS_DIR}/`);
    const file = isWorkflow ? runs : `${AGENTS_DIR}/${runs}.md`;
    listed.add(file);
    if (!existsSync(join(root, file))) {
      errors.push(`${DOC}: ${runs}: file not found`);
      continue;
    }

    const name = isWorkflow ? file : `${runs}.md`;
    let found: Settings[] = isWorkflow
      ? claudeSteps(join(root, file))
      : [readAgent(join(root, file))];
    // A listed workflow with no Claude step sets neither value.
    if (found.length === 0) found = [{ model: "", effort: "" }];
    for (const settings of found) {
      for (const field of ["model", "effort"] as const) {
        const valid = field === "model" ? validModel : validEffort;
        if (valid && settings[field] !== expected[field])
          errors.push(
            `${name}: ${field} "${settings[field] || "none"}" differs from ${DOC} ("${expected[field]}")`,
          );
      }
    }
  }

  for (const file of list(join(root, AGENTS_DIR), /\.md$/)) {
    if (!listed.has(`${AGENTS_DIR}/${file}`)) errors.push(`${file}: no row in ${DOC}`);
  }
  for (const file of list(join(root, WORKFLOWS_DIR), /\.ya?ml$/)) {
    const path = `${WORKFLOWS_DIR}/${file}`;
    if (!listed.has(path) && claudeSteps(join(root, path)).length > 0)
      errors.push(`${path}: no row in ${DOC}`);
  }
  return errors;
}
