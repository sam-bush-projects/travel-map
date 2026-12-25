import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** The checker under test. Loaded per test, so each test fails on its own. */
const load = () => import("../src/mcp.js");

const fixturesDir = join(import.meta.dirname, "fixtures/mcp");
const fixture = (path: string) => readFileSync(join(fixturesDir, path), "utf8");

interface BadCase {
  file: string;
  server: string;
  ruleWord: string;
  /** The criterion the case proves. Absent means AC-3. */
  criterion?: string;
  note: string;
}

const cases = JSON.parse(fixture("cases.json")) as BadCase[];
const badFiles = readdirSync(join(fixturesDir, "bad")).sort();
const goodFiles = readdirSync(join(fixturesDir, "good")).sort();

/** Every case the spec lists under AC-3, plus the plan's env-default case and the review's embedded-token case. */
const SPEC_CASES = [
  "readonly-missing.json",
  "readonly-false.json",
  "lockdown-missing.json",
  "toolsets-missing.json",
  "toolsets-empty.json",
  "toolsets-extra.json",
  "url-host.json",
  "type-stdio.json",
  "token-authorization.json",
  "token-other-header.json",
  "token-embedded.json",
  "unknown-server.json",
  "malformed.json.txt",
  "no-mcp-servers.json",
  "env-default.json",
];

/** The header cases AC-7 lists: case-insensitive duplicates and a header that is not allowed. */
const AC7_BAD_CASES = [
  "header-duplicate-readonly.json",
  "header-duplicate-toolsets.json",
  "header-extra-tools.json",
];

/** Good fixtures that prove a criterion other than AC-4. */
const GOOD_CRITERION: Record<string, string> = { "lowercase-headers.json": "AC-7" };

/** Cases with no server to name: exactly one problem, no exception. */
const SINGLE_PROBLEM = ["malformed.json.txt", "no-mcp-servers.json"];

describe("mcp", () => {
  for (const c of cases) {
    it(`${c.criterion ?? "AC-3"}: bad/${c.file} is rejected naming ${c.server} and "${c.ruleWord}"`, async () => {
      const { checkMcpConfig } = await load();
      const problems = checkMcpConfig(fixture(`bad/${c.file}`));
      expect(
        problems.some((p: string) => p.startsWith(c.server) && p.includes(c.ruleWord)),
        `bad/${c.file} (${c.note}): a problem starting with "${c.server}" and containing "${c.ruleWord}"; got ${JSON.stringify(problems)}`,
      ).toBe(true);
      if (SINGLE_PROBLEM.includes(c.file)) expect(problems).toHaveLength(1);
    });
  }

  it("AC-3: the bad fixtures cover every case the spec lists", () => {
    const files = cases.map((c) => c.file);
    expect(files).toEqual(expect.arrayContaining(SPEC_CASES));
    expect([...files].sort(), "every bad/ file is in cases.json, and no more").toEqual(badFiles);
    for (const file of badFiles.filter((f) => f.endsWith(".json"))) {
      expect(
        () => JSON.parse(fixture(`bad/${file}`)) as unknown,
        `bad/${file} parses`,
      ).not.toThrow();
    }
    expect(() => JSON.parse(fixture("bad/malformed.json.txt")) as unknown).toThrow();
  });

  for (const file of goodFiles) {
    it(`${GOOD_CRITERION[file] ?? "AC-4"}: good/${file} passes with no problems`, async () => {
      const { checkMcpConfig } = await load();
      expect(checkMcpConfig(fixture(`good/${file}`))).toEqual([]);
    });
  }

  it("AC-7: the header fixtures cover every case the spec lists", () => {
    const ac7 = cases.filter((c) => c.criterion === "AC-7");
    expect(ac7.map((c) => c.file).sort()).toEqual(AC7_BAD_CASES);
    const expectedRuleWord: Record<string, string> = {
      "header-duplicate-readonly.json": "duplicates",
      "header-duplicate-toolsets.json": "duplicates",
      "header-extra-tools.json": "not allowed",
    };
    for (const c of ac7) {
      expect(c.server, c.file).toBe("github");
      expect(c.ruleWord, c.file).toBe(expectedRuleWord[c.file]);
    }
    const lower = JSON.parse(fixture("good/lowercase-headers.json")) as {
      mcpServers: { github: { headers: Record<string, string> } };
    };
    const names = Object.keys(lower.mcpServers.github.headers);
    expect(names).toHaveLength(4);
    for (const name of names) expect(name).toBe(name.toLowerCase());
  });

  it("AC-4: the good fixtures include the full toolset list and a smaller subset", () => {
    const toolsets = goodFiles.map((file) => {
      const config = JSON.parse(fixture(`good/${file}`)) as {
        mcpServers: { github: { headers: Record<string, string> } };
      };
      return config.mcpServers.github.headers["X-MCP-Toolsets"];
    });
    expect(toolsets).toEqual(
      expect.arrayContaining(["repos,issues,pull_requests,actions", "repos,pull_requests"]),
    );
  });
});
