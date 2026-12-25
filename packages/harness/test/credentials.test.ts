import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../src/repo.js";

/** The scanner under test. Loaded per test, so each test fails on its own. */
const load = () => import("../src/credentials.js");
const loadMcp = () => import("../src/mcp.js");

/**
 * Repo paths allowed to hold a token-shaped string. Fixtures that need a fake
 * token are listed here, never skipped by directory. Empty today.
 */
const FIXTURE_ALLOWLIST: string[] = [];

/** Directories the fallback walk skips. */
const WALK_SKIP = new Set(["node_modules", ".git", "dist", "coverage", "worktrees"]);

/**
 * Example tokens, one per shape, keyed by the shape's name in the plan.
 * Built from parts at runtime so this file never matches a shape itself.
 */
const body = (chars: string, length: number) =>
  chars.repeat(Math.ceil(length / chars.length)).slice(0, length);
const EXAMPLES: Record<string, string> = {
  ["gh" + "p_"]: "gh" + "p_" + body("Ab1", 36),
  ["gh" + "o_"]: "gh" + "o_" + body("Cd2", 36),
  ["gh" + "u_"]: "gh" + "u_" + body("Ef3", 36),
  ["gh" + "s_"]: "gh" + "s_" + body("Gh4", 36),
  ["gh" + "r_"]: "gh" + "r_" + body("Ij5", 36),
  ["github" + "_pat_"]: "github" + "_pat_" + body("Kl6_", 82),
  ["sk" + "-ant-"]: "sk" + "-ant-" + body("Mn7-_", 20),
  ["xo" + "x[abprs]-"]: "xo" + "xb-" + body("1234-", 10),
  ["AK" + "IA"]: "AK" + "IA" + body("QR8ST9", 16),
  ["private key"]: ["-----BEGIN", "RSA", "PRIVATE", "KEY-----"].join(" "),
};

/** The other xox letters, each with a 10-character body. */
const XOX_VARIANTS = ["a", "p", "r", "s"].map((l) => "xo" + "x" + l + "-" + body("98765", 10));

/** Strings that must not be reported. */
const NEAR_MISSES = [
  `short = "${"gh" + "p_" + body("Ab1", 10)}"`,
  `bare prefix: ${"sk" + "-ant-"}`,
  `short body: ${"sk" + "-ant-" + "abc"}`,
  `bare slack prefix: ${"xo" + "xb-"}`,
  `The ${"sk" + "-"} prefix is used by some vendors.`,
  // base64 in a lockfile: the shape follows a base64 character, not a boundary.
  `integrity: sha512-${body("Zz9", 12)}${"AK" + "IA" + body("QR8ST9", 16)}`,
  `integrity: sha512-abc+${"gh" + "p_" + body("Ab1", 36)}`,
  `integrity: sha512-abc/${"AK" + "IA" + body("QR8ST9", 16)}`,
];

const ALLOW_MARKER = "credential-scan" + ": allow";

/** Tracked and untracked-but-not-ignored files, or a walk of repoRoot when there is no .git. */
function repoFiles(): string[] {
  if (existsSync(join(repoRoot, ".git"))) {
    const result = spawnSync(
      "git",
      ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      { cwd: repoRoot, env: cleanEnv(), encoding: "utf8" },
    );
    expect(result.status, `git ls-files failed: ${result.stderr}`).toBe(0);
    return [...new Set(result.stdout.split("\0").filter(Boolean))];
  }
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (WALK_SKIP.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) found.push(relative(repoRoot, full));
    }
  };
  walk(repoRoot);
  return found;
}

describe("guardrails", () => {
  it("AC-3: no tracked file matches a token shape", async () => {
    const { scanCredentials } = await load();
    const files: { path: string; text: string }[] = [];
    for (const path of repoFiles()) {
      const full = join(repoRoot, path);
      if (!existsSync(full) || !statSync(full).isFile()) continue; // deleted in the working tree
      const buffer = readFileSync(full);
      if (buffer.includes(0)) continue; // binary
      files.push({ path, text: buffer.toString("utf8") });
    }
    expect(files.length, "the scan reads some files").toBeGreaterThan(10);
    const matches = scanCredentials(files).filter(
      (m: string) => !FIXTURE_ALLOWLIST.some((path) => m.startsWith(`${path}:`)),
    );
    expect(matches).toEqual([]);
  });

  it("AC-4: each token shape is reported with path and line; allow-marked lines and near misses are not", async () => {
    const { scanCredentials } = await load();
    const names = Object.keys(EXAMPLES);
    const shapesText = ["# examples", ...names.map((name) => `token = "${EXAMPLES[name]}"`)].join(
      "\n",
    );
    const xoxText = XOX_VARIANTS.map((t) => `SLACK=${t}`).join("\n");
    const quietText = [
      ...NEAR_MISSES,
      ...names.map((name) => `fake = "${EXAMPLES[name]}" # ${ALLOW_MARKER}`),
    ].join("\n");

    const report = scanCredentials([
      { path: "a/shapes.txt", text: shapesText },
      { path: "b/slack.env.sample", text: xoxText },
      { path: "c/quiet.md", text: quietText },
    ]);

    const expected = [
      ...names.map((name, i) => `a/shapes.txt:${i + 2}: ${name}`),
      ...XOX_VARIANTS.map((_, i) => `b/slack.env.sample:${i + 1}: ${"xo" + "x[abprs]-"}`),
    ];
    for (const line of expected) expect(report, line).toContain(line);
    expect(
      report.filter((r: string) => r.startsWith("c/quiet.md:")),
      "near misses and allow-marked lines are not reported",
    ).toEqual([]);
    expect(report).toHaveLength(expected.length);
  });

  it("AC-5: checkMcpConfig() and scanCredentials() use the same exported TOKEN_SHAPES list", async () => {
    const mcpSource = readFileSync(join(repoRoot, "packages/harness/src/mcp.ts"), "utf8");
    expect(mcpSource).toMatch(
      /import\s*\{[^}]*\bTOKEN_SHAPES\b[^}]*\}\s*from\s*["']\.\/credentials\.js["']/,
    );
    for (const literal of ["gh" + "p_", "sk" + "-", "xo" + "x"]) {
      expect(mcpSource, `mcp.ts holds no ${literal} literal of its own`).not.toContain(literal);
    }

    const { TOKEN_SHAPES, scanCredentials } = await load();
    const { checkMcpConfig } = await loadMcp();
    expect(TOKEN_SHAPES.map((s: { name: string }) => s.name).sort()).toEqual(
      Object.keys(EXAMPLES).sort(),
    );
    for (const shape of TOKEN_SHAPES as readonly { name: string; prefix: string }[]) {
      const example = EXAMPLES[shape.name] ?? "";
      expect(example.startsWith(shape.prefix), `${shape.name} example starts with its prefix`).toBe(
        true,
      );
      const config = JSON.stringify(
        {
          mcpServers: {
            github: {
              type: "http",
              url: "https://api.githubcopilot.com/mcp/",
              headers: {
                Authorization: "Bearer ${GITHUB_MCP_PAT}",
                "X-MCP-Readonly": "true",
                "X-MCP-Lockdown": "true",
                "X-MCP-Toolsets": "repos,issues,pull_requests,actions",
                "X-Extra": example,
              },
            },
          },
        },
        null,
        2,
      );
      const problems = checkMcpConfig(config);
      expect(
        problems.some((p: string) => p.includes(`literal token (${shape.prefix}`)),
        `${shape.name}: checkMcpConfig names prefix ${shape.prefix}; got ${JSON.stringify(problems)}`,
      ).toBe(true);
      const line = config.split("\n").findIndex((l) => l.includes(example)) + 1;
      expect(scanCredentials([{ path: ".mcp.json", text: config }])).toEqual([
        `.mcp.json:${line}: ${shape.name}`,
      ]);
    }
  });
});
