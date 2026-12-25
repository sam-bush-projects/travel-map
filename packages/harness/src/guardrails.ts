/** The sandbox network allowlist (docs/specs/guardrails.md). */
export const ALLOWED_DOMAINS = [
  "registry.npmjs.org",
  "github.com",
  "api.github.com",
  "*.githubusercontent.com",
];

/** Commands that run outside the sandbox. */
export const EXCLUDED_COMMANDS = [
  "git push *",
  "git fetch *",
  "git pull *",
  "pnpm install*",
  "docker *",
  "pnpm test:e2e*",
  "gh *",
  "pnpm pr:queue *",
];

/** Variables hidden from sandboxed commands, each with `mode: "deny"`. */
export const CREDENTIAL_VARS = [
  "GITHUB_TOKEN",
  "GH_TOKEN",
  "GITHUB_MCP_PAT",
  "ANTHROPIC_API_KEY",
  "NPM_TOKEN",
  "CLAUDE_CODE_OAUTH_TOKEN",
];

/** Routine read and check commands. */
export const ALLOW_RULES = [
  "Bash(pnpm check)",
  "Bash(pnpm format)",
  "Bash(pnpm test)",
  "Bash(pnpm lint)",
  "Bash(pnpm typecheck)",
  "Bash(git status*)",
  "Bash(git diff*)",
  "Bash(git log*)",
  "Bash(git show*)",
  "Bash(git branch)",
  "Bash(git branch --show-current)",
  "Bash(git branch -a)",
  "Bash(git branch -r)",
];

/**
 * Paths whose edits ask first: the files that steer the harness. `Edit(path)` covers every
 * built-in file-editing tool; Claude Code never matches a `Write(path)` rule.
 */
const ASK_PATHS = [
  "/.claude/**",
  "/.github/workflows/**",
  "/.mcp.json",
  "/AGENTS.md",
  "/CLAUDE.md",
  "/scripts/**",
  "/docs/github/**",
  "/packages/harness/**",
];

export const ASK_RULES = [
  ...ASK_PATHS.map((p) => `Edit(${p})`),
  "Bash(pnpm install*)",
  "Bash(pnpm test:e2e*)",
  "Bash(pnpm pr:queue*)",
];

export const DENY_RULES = [
  ...["Read", "Edit"].flatMap((tool) => [`${tool}(**/.env)`, `${tool}(**/.env.*)`]),
  "Bash(gh pr merge*)",
  "Bash(gh pr review*--approve*)",
  "Bash(git push --force*)",
  "Bash(git push -f*)",
  "Bash(git push * --force*)",
  "Bash(git push * -f*)",
  "Bash(git push * +*)",
  "Bash(git push * main)",
  "Bash(git push *:main)",
  "Bash(git push * master)",
  "Bash(git push *:master)",
];

/** Pushes the deny rules must let through: a branch with "main" nowhere as its target. */
const PUSHES_ALLOWED = [
  "git push origin claude/domain-fix",
  "git push -u origin claude/domain-fix",
];
/** Pushes the deny rules must stop. */
const PUSHES_DENIED = ["git push origin main", "git push origin HEAD:main", "git push --force"];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Compares a list as a set; each problem names `key`. */
function sameSet(key: string, actual: unknown, expected: string[]) {
  if (!Array.isArray(actual)) return [`${key}: must be a list of ${expected.length} entries`];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const item of actual) {
    const text = JSON.stringify(item);
    if (typeof item !== "string") problems.push(`${key}: entry ${text} is not a string`);
    else if (seen.has(item)) problems.push(`${key}: duplicate ${text}`);
    else if (!expected.includes(item)) {
      problems.push(`${key}: extra ${text}`);
    }
    if (typeof item === "string") seen.add(item);
  }
  for (const item of expected) {
    if (!seen.has(item)) problems.push(`${key}: missing ${JSON.stringify(item)}`);
  }
  return problems;
}

/** A permission rule glob: `*` matches any text, the rest is literal, anchored at both ends. */
function globMatches(glob: string, text: string): boolean {
  const source = glob
    .split("*")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${source}$`, "s").test(text);
}

/** The Bash rules in a deny list, without the `Bash(…)` wrapper. */
function bashGlobs(rules: unknown): string[] {
  if (!Array.isArray(rules)) return [];
  return rules
    .filter((r): r is string => typeof r === "string")
    .map((r) => /^Bash\((.*)\)$/s.exec(r)?.[1])
    .filter((g): g is string => g !== undefined);
}

function sandboxProblems(sandbox: unknown): string[] {
  if (!isObject(sandbox)) return ["sandbox: must be an object with the sandbox settings"];
  const problems: string[] = [];
  if (sandbox.enabled !== true) {
    problems.push(`sandbox.enabled must be true, got ${JSON.stringify(sandbox.enabled)}`);
  }
  if (sandbox.failIfUnavailable !== true) {
    problems.push(
      `sandbox.failIfUnavailable must be true, got ${JSON.stringify(sandbox.failIfUnavailable)}`,
    );
  }
  if (sandbox.allowUnsandboxedCommands !== false) {
    problems.push(
      `sandbox.allowUnsandboxedCommands must be false, got ${JSON.stringify(sandbox.allowUnsandboxedCommands)}`,
    );
  }
  const network = isObject(sandbox.network) ? sandbox.network : {};
  problems.push(
    ...sameSet("sandbox.network.allowedDomains", network.allowedDomains, ALLOWED_DOMAINS),
  );
  problems.push(
    ...sameSet("sandbox.excludedCommands", sandbox.excludedCommands, EXCLUDED_COMMANDS),
  );
  if (isObject(sandbox.filesystem) && "allowWrite" in sandbox.filesystem) {
    problems.push(
      "sandbox.filesystem.allowWrite must not be set; writes stay in the repo and the temp directory",
    );
  }
  const credentials = isObject(sandbox.credentials) ? sandbox.credentials : {};
  const envVars = credentials.envVars;
  if (!Array.isArray(envVars)) {
    problems.push(`sandbox.credentials.envVars: must list ${CREDENTIAL_VARS.join(", ")}`);
  } else {
    const names: unknown[] = [];
    for (const entry of envVars as unknown[]) {
      const name = isObject(entry) ? entry.name : undefined;
      names.push(name);
      if (!isObject(entry) || entry.mode !== "deny") {
        problems.push(`sandbox.credentials.envVars: ${JSON.stringify(name)} must have mode "deny"`);
      }
    }
    problems.push(...sameSet("sandbox.credentials.envVars", names, CREDENTIAL_VARS));
  }
  return problems;
}

function permissionProblems(permissions: unknown): string[] {
  if (!isObject(permissions)) return ["permissions: must be an object with the permission rules"];
  const problems: string[] = [];
  if (permissions.disableBypassPermissionsMode !== "disable") {
    problems.push(
      `permissions.disableBypassPermissionsMode must be "disable", got ${JSON.stringify(permissions.disableBypassPermissionsMode)}`,
    );
  }
  problems.push(...sameSet("permissions.allow", permissions.allow, ALLOW_RULES));
  problems.push(...sameSet("permissions.ask", permissions.ask, ASK_RULES));
  problems.push(...sameSet("permissions.deny", permissions.deny, DENY_RULES));
  const globs = bashGlobs(permissions.deny);
  for (const probe of PUSHES_ALLOWED) {
    const rule = globs.find((g) => globMatches(g, probe));
    if (rule !== undefined) {
      problems.push(`permissions.deny: Bash(${rule}) denies "${probe}", a push to a branch`);
    }
  }
  for (const probe of PUSHES_DENIED) {
    if (!globs.some((g) => globMatches(g, probe))) {
      problems.push(`permissions.deny: no Bash rule denies "${probe}"`);
    }
  }
  return problems;
}

/**
 * Checks the text of `.claude/settings.json` against the guardrails spec.
 * Returns one problem per broken rule, each naming its key. An empty list
 * means the settings pass. The `hooks` block is not checked here.
 */
export function checkGuardrails(settingsText: string): string[] {
  let settings: unknown;
  try {
    settings = JSON.parse(settingsText);
  } catch (error) {
    return [`settings.json: not valid JSON (${(error as Error).message})`];
  }
  if (!isObject(settings)) return ["settings.json: must be a JSON object"];
  return [...sandboxProblems(settings.sandbox), ...permissionProblems(settings.permissions)];
}
