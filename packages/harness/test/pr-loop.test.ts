import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { checkAgents, readAgent } from "../src/agents.js";
import { headings, sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

/** Reads a repo file. Called inside each test, so a missing file fails only its criterion. */
const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

const TEMPLATE = ".github/pull_request_template.md";
const WORKFLOW = ".github/workflows/ai-review.yml";

const TEMPLATE_HEADINGS = [
  "What changed and why",
  "Spec",
  "Acceptance criteria",
  "Commands run",
  "Migrations",
  "Risks",
  "Reviewer checklist",
];

/** The tool allowlist the spec gives the CI reviewer, exactly. */
const ALLOWED_TOOLS = [
  "Read",
  "Grep",
  "Glob",
  "Bash(git diff:*)",
  "Bash(git log:*)",
  "Bash(git show:*)",
  "Bash(gh pr diff:*)",
  "Bash(gh pr comment:*)",
];

interface Step {
  id?: string;
  uses?: string;
  run?: string;
  if?: string;
  env?: Record<string, unknown>;
  with?: Record<string, unknown>;
  "continue-on-error"?: unknown;
}
interface Concurrency {
  group?: string;
  "cancel-in-progress"?: unknown;
}
interface Job {
  if?: string;
  permissions?: unknown;
  concurrency?: Concurrency | string;
  "timeout-minutes"?: number;
  steps: Step[];
}
interface Workflow {
  on: Record<string, { types?: string[] } | null>;
  permissions?: unknown;
  concurrency?: Concurrency | string;
  jobs: Record<string, Job>;
}

/** Major version of a `uses: owner/repo@vN` reference, or NaN. */
function majorVersion(uses: string): number {
  const match = /@v(\d+)/.exec(uses);
  return match?.[1] ? Number(match[1]) : Number.NaN;
}

/** Strips the common leading indentation from every line. */
function dedent(lines: string[]): string {
  const indents = lines.filter((l) => l.trim() !== "").map((l) => /^ */.exec(l)?.[0].length ?? 0);
  const min = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(min)).join("\n");
}

/** The PR body the open-pr skill writes: its `-F body=@- <<'EOF'` heredoc, dedented. */
function openPrBody(skill: string): string {
  const lines = skill.split("\n");
  const start = lines.findIndex((l) => l.includes("body=@- <<'EOF'"));
  if (start === -1) return "";
  const end = lines.findIndex((l, i) => i > start && l.trim() === "EOF");
  return dedent(lines.slice(start + 1, end === -1 ? undefined : end));
}

/** The CI reviewer's `--max-turns` value from the AGENTS.md Limits table. */
function ciReviewerLimit(agentsMd: string): Record<string, string> | undefined {
  return tableUnder(agentsMd, "Limits").find((r) => r.Limit?.includes("CI reviewer"));
}

describe("pr-loop", () => {
  it("AC-1: the PR template has the seven sections in order, a Spec: line, the six-item checklist and the human-merges footer", () => {
    const template = read(TEMPLATE);
    expect(headings(template, 2)).toEqual(TEMPLATE_HEADINGS);

    expect(sectionText(template, "Spec")).toMatch(/^Spec: docs\/specs\/(<slug>|[a-z0-9-]+)\.md$/m);

    const items = sectionText(template, "Reviewer checklist")
      .split("\n")
      .filter((l) => l.trim().startsWith("- [ ]"))
      .map((l) => l.toLowerCase());
    expect(items, "six checklist items").toHaveLength(6);
    const expectItem = (what: string, ...words: string[]) =>
      expect(
        items.some((i) => words.every((w) => i.includes(w))),
        `a checklist item: ${what} (${words.join(", ")})`,
      ).toBe(true);
    expectItem("the spec is approved and linked", "spec", "approved", "linked");
    expectItem("every criterion has a test or live procedure", "ac-n:", "live procedure");
    expectItem("no test weakened, skipped or edited", "weakened", "skipped");
    expectItem("docs updated", "docs", "updated");
    expectItem("no secrets", "secrets");
    expectItem("every check has finished and is green", "every check", "finished", "green");

    const lastLine = template
      .split("\n")
      .filter((l) => l.trim() !== "")
      .at(-1)
      ?.toLowerCase();
    expect(lastLine, "the footer is the last line").toMatch(/a human merges/);
    for (const word of ["never merge", "approve", "auto-merge"]) {
      expect(lastLine, `the footer says agents ${word}`).toContain(word);
    }
  });

  it("AC-2: open-pr's PR body headings match the template exactly and its Steps say to fill in the template", () => {
    const skill = read(".claude/skills/open-pr/SKILL.md");
    const body = openPrBody(skill);
    expect(body, "open-pr has a -F body=@- <<'EOF' heredoc").not.toBe("");
    expect(headings(body, 2)).toEqual(headings(read(TEMPLATE), 2));

    const steps = sectionText(skill, "Steps");
    expect(steps).toContain(`\`${TEMPLATE}\``);
    expect(steps.toLowerCase()).toMatch(/fill in[^.]*template/);
  });

  it("AC-4: ai-review.yml triggers, skips, permissions, timeout, concurrency, checkout, PR_BODY env, pinned action, inputs, claude_args and prompt are as the spec says", () => {
    const workflow = parse(read(WORKFLOW)) as Workflow;

    // Triggers.
    expect(Object.keys(workflow.on)).toEqual(["pull_request"]);
    expect([...(workflow.on.pull_request?.types ?? [])]).toEqual(["labeled"]);

    const job = workflow.jobs["ai-review"];
    expect(job, "a job named `ai-review`").toBeDefined();
    if (!job) return;

    // Skips drafts and forks.
    const jobIf = job.if ?? "";
    expect(jobIf).toMatch(/github\.event\.label\.name\s*==\s*'ai-review'/);
    expect(jobIf).toContain("github.event.pull_request.draft");
    expect(jobIf).toMatch(
      /github\.event\.pull_request\.head\.repo\.full_name\s*==\s*github\.repository\b|github\.repository\s*==\s*github\.event\.pull_request\.head\.repo\.full_name/,
    );

    // Permissions, timeout.
    expect(job.permissions ?? workflow.permissions).toEqual({
      contents: "read",
      "pull-requests": "write",
    });
    expect(job["timeout-minutes"]).toBe(15);

    // Concurrency per PR.
    const concurrency = job.concurrency ?? workflow.concurrency;
    expect(typeof concurrency, "concurrency is a group with cancel-in-progress").toBe("object");
    const group = typeof concurrency === "object" ? (concurrency.group ?? "") : "";
    expect(group).toMatch(
      /github\.event\.pull_request\.number|github\.head_ref|github\.event\.pull_request\.head\.ref/,
    );
    expect(typeof concurrency === "object" && concurrency["cancel-in-progress"]).toBe(true);

    // Checkout v7 or later, full history.
    const checkoutIndex = job.steps.findIndex((s) => s.uses?.startsWith("actions/checkout@"));
    const checkout = job.steps[checkoutIndex];
    expect(checkout, "an actions/checkout step").toBeDefined();
    expect(majorVersion(checkout?.uses ?? "")).toBeGreaterThanOrEqual(7);
    expect(checkout?.with?.["fetch-depth"], "full history").toBe(0);

    // pr-spec-path.mjs with PR_BODY in env, never interpolated into run.
    const specIndex = job.steps.findIndex((s) => s.run?.includes("scripts/pr-spec-path.mjs"));
    const specStep = job.steps[specIndex];
    expect(specStep, "a step runs scripts/pr-spec-path.mjs").toBeDefined();
    expect(String(specStep?.env?.["PR_BODY"] ?? "")).toContain("github.event.pull_request.body");
    expect(specStep?.["continue-on-error"], "a bad Spec: line fails the job").toBeUndefined();
    for (const [name, j] of Object.entries(workflow.jobs)) {
      for (const step of j.steps) {
        expect(step.run ?? "", `${name}: run: never interpolates the PR body or title`).not.toMatch(
          /\$\{\{[^}]*github\.event\.pull_request\.(body|title)/,
        );
      }
    }

    // claude-code-action, pinned, with its inputs.
    const actionIndex = job.steps.findIndex((s) =>
      s.uses?.startsWith("anthropics/claude-code-action@"),
    );
    const action = job.steps[actionIndex];
    expect(action, "an anthropics/claude-code-action step").toBeDefined();
    expect(action?.uses).toMatch(/^anthropics\/claude-code-action@v\d+$/);
    expect(checkoutIndex).toBeLessThan(specIndex);
    expect(specIndex, "the spec path is checked before the reviewer runs").toBeLessThan(
      actionIndex,
    );
    expect(action?.if ?? "", "the reviewer does not run after a failed step").not.toMatch(
      /always\(\)|failure\(\)/,
    );

    const inputs = action?.with ?? {};
    expect(String(inputs["claude_code_oauth_token"] ?? "")).toContain(
      "secrets.CLAUDE_CODE_OAUTH_TOKEN",
    );
    expect(inputs["anthropic_api_key"], "no API key input").toBeUndefined();
    expect(String(inputs["github_token"] ?? "")).toContain("secrets.GITHUB_TOKEN");
    expect([true, "true"]).toContain(inputs["use_sticky_comment"]);

    // claude_args: max turns from Limits, strict permission mode, exact allowlist, a model alias.
    const args = String(inputs["claude_args"] ?? "");
    const limit = ciReviewerLimit(read("AGENTS.md"));
    expect(limit, "AGENTS.md Limits has a CI reviewer row").toBeDefined();
    const maxTurns = /--max-turns[\s=]+(\d+)/.exec(args)?.[1];
    expect(maxTurns, "claude_args has --max-turns <n>").toBeDefined();
    expect(Number(maxTurns)).toBe(Number(limit?.Value));
    expect(args).toMatch(/--permission-mode[\s=]+default\b/);
    const allowFlags = [...args.matchAll(/--allowed-?tools[\s=]+(?:"([^"]*)"|'([^']*)')/gi)];
    expect(allowFlags, "one quoted --allowedTools list").toHaveLength(1);
    const allowed = (allowFlags[0]?.[1] ?? allowFlags[0]?.[2] ?? "")
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    expect([...allowed].sort()).toEqual([...ALLOWED_TOOLS].sort());
    expect(args).toMatch(/--model[\s=]+(opus|sonnet|haiku)(?![\w-])/);

    // Prompt: follow reviewer.md, spec path and base ref only, one comment.
    const prompt = String(inputs["prompt"] ?? "");
    expect(prompt).toContain(".claude/agents/reviewer.md");
    expect(prompt).toMatch(/steps\.[\w-]+\.outputs\./);
    expect(prompt).toMatch(/github\.(event\.pull_request\.)?base[._]ref/);
    expect(prompt).not.toMatch(/github\.event\.pull_request\.(body|title)/);
    expect(prompt.toLowerCase()).toMatch(/\bone\b[^.]*comment/);
  });

  it("AC-5: CODEOWNERS has exactly one rule, * @sbush92", () => {
    const rules = read(".github/CODEOWNERS")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l !== "" && !l.startsWith("#"))
      .map((l) => l.split(/\s+/).join(" "));
    expect(rules).toEqual(["* @sbush92"]);
  });

  it("AC-6: the main ruleset targets the default branch, is active, has no bypass actors and the four rules", () => {
    const ruleset = JSON.parse(read("docs/github/ruleset-main.json")) as {
      target?: string;
      enforcement?: string;
      bypass_actors?: unknown[];
      conditions?: { ref_name?: { include?: string[] } };
      rules?: Array<{ type: string; parameters?: Record<string, unknown> }>;
    };
    expect(ruleset.target).toBe("branch");
    expect(ruleset.conditions?.ref_name?.include).toEqual(["~DEFAULT_BRANCH"]);
    expect(ruleset.enforcement).toBe("active");
    expect(ruleset.bypass_actors).toEqual([]);

    const rules = ruleset.rules ?? [];
    expect(rules.map((r) => r.type).sort()).toEqual([
      "deletion",
      "non_fast_forward",
      "pull_request",
      "required_status_checks",
    ]);
    const pr = rules.find((r) => r.type === "pull_request");
    expect(pr?.parameters?.["required_approving_review_count"]).toBe(0);
    const checks = rules.find((r) => r.type === "required_status_checks")?.parameters ?? {};
    const contexts = ((checks["required_status_checks"] ?? []) as Array<{ context: string }>).map(
      (c) => c.context,
    );
    expect(contexts).toEqual(["check", "pr-title"]);
    expect(checks["strict_required_status_checks_policy"]).toBe(true);
  });

  it("AC-7: AGENTS.md Pull requests section with .claude/rules/pr.md, the ruleset command in docs/setup.md, and the CI reviewer Limits row", () => {
    const agentsMd = read("AGENTS.md");
    const section = sectionText(agentsMd, "Pull requests");
    for (const text of [TEMPLATE, "in session", ".claude/rules/pr.md"]) {
      expect(section, `Pull requests names ${text}`).toContain(text);
    }
    expect(section.toLowerCase()).toMatch(/every check has\s+(\*\*)?finished/);

    // The rest is in the section or in the rule file it points to.
    const detail = `${section}\n${read(".claude/rules/pr.md")}`;
    for (const text of [
      "ai-review.yml",
      ".github/CODEOWNERS",
      "loads `.claude/`",
      "base branch",
      "`ai-review` label",
      "CLAUDE_CODE_OAUTH_TOKEN",
    ]) {
      expect(detail, `Pull requests or pr.md names ${text}`).toContain(text);
    }
    expect(read("docs/setup.md"), "docs/setup.md has the ruleset command").toContain(
      "gh api -X POST repos/sam-bush-projects/travel-map/rulesets --input docs/github/ruleset-main.json",
    );

    const row = ciReviewerLimit(agentsMd);
    expect(row, "Limits has a CI reviewer row").toBeDefined();
    expect(row?.Value).toMatch(/^\d+$/);
    expect(row?.["Set in"]).toContain(WORKFLOW);
  });

  it("AC-10: reviewer.md has an In CI section allowing one PR comment and treating pnpm check as covered by the check job", () => {
    const path = ".claude/agents/reviewer.md";
    const reviewer = read(path);
    const inCi = sectionText(reviewer, "In CI");
    expect(inCi, "a `## In CI` section").not.toBe("");
    expect(inCi).toContain(WORKFLOW);
    expect(inCi).toContain("gh pr comment");
    expect(inCi.toLowerCase()).toMatch(/\bone\b[^.]*comment/);
    expect(inCi).toContain("pnpm check");
    expect(inCi).toMatch(/`check` job|check job/);

    // Unchanged outside the section: frontmatter, tools, Never list.
    const agent = readAgent(join(repoRoot, path));
    expect(agent.tools).toEqual(["Read", "Grep", "Glob", "Bash"]);
    expect(agent.maxTurns).toBe(30);
    const never = sectionText(reviewer, "Never");
    for (const line of [
      "- Never edit, create or delete files. Use Bash only for read-only commands: `git diff`, `git log`, `git show`, `git status`, `grep`, `pnpm check`.",
      "- Never commit, push, comment on a PR, approve or merge.",
      "- Never accept a criterion as proven because a report says so. Find and read the test.",
    ]) {
      expect(never).toContain(line);
    }
    expect(checkAgents(join(repoRoot, ".claude/agents"), read("AGENTS.md"))).toEqual([]);
  });
  it("AC-11: open-pr runs the reviewer in session before the commit and records its verdict; the template has a line for it", () => {
    const steps = sectionText(read(".claude/skills/open-pr/SKILL.md"), "Steps");
    const reviewAt = steps.search(/`reviewer`/);
    const commitAt = steps.indexOf("git commit -F -");
    expect(reviewAt, "Steps run the `reviewer` subagent").toBeGreaterThan(-1);
    expect(reviewAt, "the review comes before the commit").toBeLessThan(commitAt);
    const reviewStep = steps.slice(reviewAt, commitAt);
    expect(reviewStep).toMatch(/only the spec path and the base ref/);
    expect(reviewStep).toContain("implement-spec");
    expect(reviewStep.toLowerCase()).toMatch(
      /blocking findings[^.]*stop|stop[^.]*blocking findings/,
    );
    expect(reviewStep).toContain("Commands run");

    const commandsRun = sectionText(read(TEMPLATE), "Commands run");
    expect(commandsRun).toMatch(/^- Reviewer \(in session\)/m);
  });

  it("AC-12: the agent ticks what it has checked, and the last item only once the PR is queued", () => {
    const comment = /<!--([\s\S]*?)-->/.exec(
      sectionText(read(TEMPLATE), "Reviewer checklist"),
    )?.[1];
    expect(comment, "the template's checklist has a comment").toMatch(
      /agent ticks each item it has checked itself/,
    );
    expect(comment).toMatch(/leaves the rest empty with a short reason/);

    const skill = read(".claude/skills/open-pr/SKILL.md");
    /** The text of one numbered step, up to the next number. */
    const step = (n: number) => {
      const from = skill.search(new RegExp(`^${n}\\. `, "m"));
      const to = skill.search(new RegExp(`^(${n + 1}\\. |## Never)`, "m"));
      return from === -1 ? "" : skill.slice(from, Math.max(from, to));
    };
    const open = step(8);
    expect(open).toMatch(/In the body you send, tick[^.]*each item[^.]*checked yourself/);
    expect(open).toMatch(/Leave an item empty, with a short reason/);
    expect(open).toMatch(/Leave the last item[^.]*empty/);
    const items = openPrBody(skill).match(/^- \[.\] .*/gm);
    expect(items, "open-pr's body has the template's items").toEqual(
      read(TEMPLATE).match(/^- \[.\] .*/gm),
    );

    const fix = step(11);
    expect(fix).toMatch(/checklist again[^.]*always untick the last item/);

    const queue = step(13);
    const queueAt = queue.indexOf("pnpm pr:queue <n>");
    const tickAt = queue.search(/Once it says the PR is queued[^.]*tick the last item/);
    expect(queueAt).toBeGreaterThan(-1);
    expect(tickAt, "step 13 ticks the last item after queueing").toBeGreaterThan(queueAt);
    expect(queue.slice(tickAt)).toMatch(/^[^.]*\. Not before:/);

    expect(sectionText(skill, "Never")).toMatch(/Never tick a checklist item you have not checked/);
  });
});
