import { TOKEN_SHAPES } from "./credentials.js";

/** The toolsets the `github` server may enable (docs/specs/mcp.md). */
export const GITHUB_TOOLSETS = ["repos", "issues", "pull_requests", "actions"];

const GITHUB_URL = "https://api.githubcopilot.com/mcp/";
const GITHUB_AUTHORIZATION = "Bearer ${GITHUB_MCP_PAT}";
/** The only headers the `github` server may set, compared ignoring case. */
const GITHUB_HEADERS = ["Authorization", "X-MCP-Readonly", "X-MCP-Lockdown", "X-MCP-Toolsets"];

/**
 * Prefixes of literal tokens, from the shared TOKEN_SHAPES list, matched at the
 * start of a value or after any non-alphanumeric character.
 */
const TOKEN = new RegExp(
  `(?:^|[^A-Za-z0-9])(${[...new Set(TOKEN_SHAPES.map((s) => s.prefix))]
    .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|")})`,
);

/** A `${…}` reference must hold a bare variable name. */
const REFERENCE = /\$\{([^}]*)\}/g;
const VARIABLE = /^[A-Z_][A-Z0-9_]*$/;

type Server = Record<string, unknown>;
type RuleSet = (server: Server) => string[];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Read-only rules for GitHub's hosted MCP server. Problems omit the server name. */
function githubRules(server: Server): string[] {
  const problems: string[] = [];
  if (server.type !== "http")
    problems.push(`type must be "http", got ${JSON.stringify(server.type)}`);
  if (server.url !== GITHUB_URL) {
    problems.push(`url must be exactly ${GITHUB_URL}, got ${JSON.stringify(server.url)}`);
  }
  const headers: Record<string, unknown> = {};
  const raw = isObject(server.headers) ? server.headers : {};
  const seen = new Map<string, string>();
  for (const [name, value] of Object.entries(raw)) {
    const canonical = GITHUB_HEADERS.find((h) => h.toLowerCase() === name.toLowerCase());
    const earlier = seen.get(name.toLowerCase());
    if (earlier !== undefined) {
      problems.push(`header ${name} duplicates ${earlier}; header names ignore case`);
    } else {
      seen.set(name.toLowerCase(), name);
    }
    if (!canonical) {
      problems.push(`header ${name} is not allowed; allowed: ${GITHUB_HEADERS.join(", ")}`);
    } else if (earlier === undefined) {
      headers[canonical] = value;
    }
  }
  for (const name of ["X-MCP-Readonly", "X-MCP-Lockdown"]) {
    if (headers[name] !== "true") {
      problems.push(
        `header ${name} must be the string "true", got ${JSON.stringify(headers[name])}`,
      );
    }
  }
  const toolsets = headers["X-MCP-Toolsets"];
  if (typeof toolsets !== "string" || toolsets.trim() === "") {
    problems.push(`header X-MCP-Toolsets must list toolsets from ${GITHUB_TOOLSETS.join(",")}`);
  } else {
    for (const toolset of toolsets.split(",").map((t) => t.trim())) {
      if (!GITHUB_TOOLSETS.includes(toolset)) {
        problems.push(
          `header X-MCP-Toolsets has "${toolset}", not one of ${GITHUB_TOOLSETS.join(",")}`,
        );
      }
    }
  }
  if (headers.Authorization !== GITHUB_AUTHORIZATION) {
    problems.push(`header Authorization must be exactly "${GITHUB_AUTHORIZATION}"`);
  }
  return problems;
}

/** One rule set per known server. A server with no rule set fails the check. */
const RULES: Record<string, RuleSet> = { github: githubRules };

/** Every string value in `value`, with its JSON path. */
function strings(value: unknown, path: string): [string, string][] {
  if (typeof value === "string") return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((item, i) => strings(item, `${path}[${i}]`));
  if (isObject(value)) {
    return Object.entries(value).flatMap(([key, item]) => strings(item, `${path}.${key}`));
  }
  return [];
}

/** Literal tokens and `${…}` references that do not name a bare variable. */
function valueProblems(value: unknown, path: string): string[] {
  const problems: string[] = [];
  for (const [where, text] of strings(value, path)) {
    const token = TOKEN.exec(text);
    if (token) problems.push(`${where} looks like a literal token (${token[1]}…)`);
    for (const ref of text.matchAll(REFERENCE)) {
      if (!VARIABLE.test(ref[1] ?? "")) {
        problems.push(`${where} has \${${ref[1]}}, which must be a bare variable name`);
      }
    }
  }
  return problems;
}

/**
 * Checks the text of a `.mcp.json`. Returns one problem per broken rule, each
 * starting with the server name (or `.mcp.json` when there is no server to
 * name). An empty list means the configuration passes.
 */
export function checkMcpConfig(text: string): string[] {
  let config: unknown;
  try {
    config = JSON.parse(text);
  } catch (error) {
    return [`.mcp.json: not valid JSON (${(error as Error).message})`];
  }
  if (!isObject(config) || !isObject(config.mcpServers)) {
    return [".mcp.json: no mcpServers object"];
  }
  const problems: string[] = [];
  for (const [key, value] of Object.entries(config)) {
    if (key === "mcpServers") continue;
    problems.push(...valueProblems(value, key).map((p) => `.mcp.json: ${p}`));
  }
  for (const [name, server] of Object.entries(config.mcpServers)) {
    const rules = RULES[name];
    const found: string[] = [];
    if (!rules) found.push(`no rule set for this server; add one in packages/harness/src/mcp.ts`);
    else if (!isObject(server)) found.push("server entry must be an object");
    else found.push(...rules(server));
    found.push(...valueProblems(server, name));
    problems.push(...found.map((p) => `${name}: ${p}`));
  }
  return problems;
}
