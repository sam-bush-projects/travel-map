import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { headings, parseFrontmatter, tableUnder } from "./markdown.js";

export interface AgentRule {
  /** Every tool the agent may have. */
  tools: string[];
  /** Read-only agents may not have editing tools. */
  readOnly: boolean;
  /** The agent's turn cap, as in the spec. The Limits table must agree. */
  maxTurns: number;
}

const READ = ["Read", "Grep", "Glob"];
const EDIT = ["Edit", "Write"];

/** The agents from docs/specs/subagents.md and docs/specs/refactor-step.md. */
export const AGENT_RULES: Record<string, AgentRule> = {
  planner: { tools: READ, readOnly: true, maxTurns: 30 },
  "test-writer": { tools: [...READ, ...EDIT, "Bash"], readOnly: false, maxTurns: 40 },
  implementer: { tools: [...READ, ...EDIT, "Bash"], readOnly: false, maxTurns: 60 },
  refactorer: { tools: [...READ, ...EDIT, "Bash"], readOnly: false, maxTurns: 30 },
  reviewer: { tools: [...READ, "Bash"], readOnly: true, maxTurns: 30 },
};

const EDITING_TOOLS = ["Edit", "Write", "MultiEdit", "NotebookEdit"];
const SPAWNING_TOOLS = ["Agent", "Task"];
export const AGENT_SECTIONS = ["Inputs", "Steps", "Never", "Stop and report if", "Report format"];

export interface Agent {
  name: string;
  description: string;
  tools: string[];
  model: string;
  effort: string;
  maxTurns: number;
  body: string;
}

/** Parses an agent file's frontmatter and body. */
export function readAgent(path: string): Agent {
  const { data, body } = parseFrontmatter(readFileSync(path, "utf8"));
  const tools = String(data.tools ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  return {
    name: String(data.name ?? ""),
    description: String(data.description ?? "").trim(),
    tools,
    model: String(data.model ?? ""),
    effort: String(data.effort ?? ""),
    maxTurns: Number(data.maxTurns),
    body,
  };
}

/** `maxTurns` per agent from the AGENTS.md Limits table: rows like "`planner` maxTurns". */
export function limitsMaxTurns(agentsMd: string): Map<string, number> {
  const limits = new Map<string, number>();
  for (const row of tableUnder(agentsMd, "Limits")) {
    const match = /`([a-z-]+)`\s+`?maxTurns`?/.exec(row.Limit ?? "");
    if (match?.[1]) limits.set(match[1], Number(row.Value));
  }
  return limits;
}

/**
 * Checks every agent file in `agentsDir` against AGENT_RULES and the Limits
 * table in `agentsMd`. Returns one message per problem, each starting with the
 * file name. Empty means the agents are consistent.
 */
export function checkAgents(agentsDir: string, agentsMd: string): string[] {
  const errors: string[] = [];
  const files = existsSync(agentsDir)
    ? readdirSync(agentsDir).filter((f) => f.endsWith(".md"))
    : [];
  const limits = limitsMaxTurns(agentsMd);

  for (const name of Object.keys(AGENT_RULES)) {
    if (!files.includes(`${name}.md`)) errors.push(`${name}.md: missing from ${agentsDir}`);
  }

  for (const file of files.sort()) {
    const expectedName = basename(file, ".md");
    const rule = AGENT_RULES[expectedName];
    if (!rule) {
      errors.push(`${file}: unexpected agent (not in docs/specs/subagents.md)`);
      continue;
    }
    const agent = readAgent(join(agentsDir, file));

    if (agent.name !== expectedName)
      errors.push(`${file}: frontmatter name "${agent.name}" should be "${expectedName}"`);
    if (!agent.description) errors.push(`${file}: frontmatter description is empty`);
    if (!agent.model) errors.push(`${file}: frontmatter model is empty`);
    if (agent.tools.length === 0) errors.push(`${file}: frontmatter tools is empty`);

    for (const tool of agent.tools) {
      if (SPAWNING_TOOLS.includes(tool))
        errors.push(`${file}: has ${tool}; subagents never start subagents`);
      else if (rule.readOnly && EDITING_TOOLS.includes(tool))
        errors.push(`${file}: read-only agent has ${tool}`);
      else if (!rule.tools.includes(tool))
        errors.push(`${file}: tool ${tool} is not allowed for ${expectedName}`);
    }

    if (!Number.isInteger(agent.maxTurns) || agent.maxTurns < 1 || agent.maxTurns > 100) {
      errors.push(`${file}: maxTurns must be an integer from 1 to 100`);
    } else if (limits.get(expectedName) !== agent.maxTurns) {
      errors.push(
        `${file}: maxTurns ${agent.maxTurns} differs from the AGENTS.md Limits table (${limits.get(expectedName) ?? "no row"})`,
      );
    }

    const found = headings(agent.body, 2);
    for (const section of AGENT_SECTIONS) {
      if (!found.includes(section)) errors.push(`${file}: missing section "## ${section}"`);
    }
  }
  return errors;
}
