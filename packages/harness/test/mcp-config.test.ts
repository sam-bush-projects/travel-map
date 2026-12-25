import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sectionText } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

/** The checker under test. Loaded per test, so each test fails on its own. */
const load = () => import("../src/mcp.js");

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

describe("mcp", () => {
  it("AC-1: the repo .mcp.json passes checkMcpConfig() and has exactly one server, github", async () => {
    expect(existsSync(join(repoRoot, ".mcp.json")), ".mcp.json exists at the repo root").toBe(true);
    const text = read(".mcp.json");
    const { checkMcpConfig } = await load();
    expect(checkMcpConfig(text)).toEqual([]);
    const config = JSON.parse(text) as { mcpServers?: Record<string, unknown> };
    expect(Object.keys(config.mcpServers ?? {})).toEqual(["github"]);
  });

  it("AC-2: .claude/settings.json sets neither enableAllProjectMcpServers nor enabledMcpjsonServers", () => {
    const settings = JSON.parse(read(".claude/settings.json")) as Record<string, unknown>;
    expect(settings).not.toHaveProperty("enableAllProjectMcpServers");
    expect(settings).not.toHaveProperty("enabledMcpjsonServers");
  });

  it("AC-5: the AGENTS.md Connected tools section names github, read-only, GITHUB_MCP_PAT, docs/setup.md (which has the read -rs command), no token in a file or ~/.bashrc, and writes via gh", () => {
    const section = sectionText(read("AGENTS.md"), "Connected tools");
    expect(section.trim(), "AGENTS.md has a Connected tools section").not.toBe("");
    expect(section).not.toMatch(/^\s*Planned \(Layer 8\)\.\s*$/);
    expect(section).toContain("github");
    expect(section).toMatch(/read-only/i);
    expect(section).toContain("GITHUB_MCP_PAT");
    expect(section).toContain("docs/setup.md");
    expect(read("docs/setup.md"), "docs/setup.md has the read -rs command").toContain(
      "read -rs GITHUB_MCP_PAT && export GITHUB_MCP_PAT",
    );
    const lines = section.split("\n");
    expect(
      lines.some((l) => /never/i.test(l) && /file/i.test(l) && l.includes("~/.bashrc")),
      "one line says never put the token in a file or ~/.bashrc",
    ).toBe(true);
    expect(
      lines.some((l) => /\bwrites?\b/i.test(l) && /\bgh\b/.test(l)),
      "one line says writes go through gh",
    ).toBe(true);
  });
});
