import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

const doc = readFileSync(join(repoRoot, "docs/testing.md"), "utf8");

describe("test-pyramid", () => {
  it("AC-1: docs/testing.md defines every tier and the lowest-tier rule", () => {
    const rows = tableUnder(doc, "Tiers");
    const tiers = rows.map((r) => (r.Tier ?? "").split(/\s+/)[0]?.toLowerCase());
    expect(tiers).toEqual(["unit", "fixture", "integration", "e2e"]);
    for (const row of rows) {
      for (const column of ["Files", "Command", "Runs in"]) {
        expect(row[column]?.trim(), `${row.Tier}: ${column}`).toBeTruthy();
      }
    }
    expect(doc.toLowerCase()).toContain("pick the lowest tier that proves the criterion");
  });
});
