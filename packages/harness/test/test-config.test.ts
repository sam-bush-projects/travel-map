import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkCleanEnvSource, checkNetworkGuard, checkNoHarnessImports } from "../src/packages.js";
import { repoRoot } from "../src/repo.js";

const packagesDir = join(repoRoot, "packages");

describe("test-pyramid", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** A packages dir with one package per entry: name -> files. */
  function fakePackages(packages: Record<string, Record<string, string>>): string {
    const dir = mkdtempSync(join(tmpdir(), "packages-"));
    dirs.push(dir);
    for (const [name, files] of Object.entries(packages)) {
      for (const [path, content] of Object.entries(files)) {
        mkdirSync(join(dir, name, path, ".."), { recursive: true });
        writeFileSync(join(dir, name, path), content);
      }
    }
    return dir;
  }

  const manifest = JSON.stringify({ scripts: { test: "vitest run" } });

  it("AC-5: a package whose vitest config does not load the network guard is reported", () => {
    const dir = fakePackages({
      guarded: {
        "package.json": manifest,
        "vitest.config.ts": 'export default { test: { setupFiles: ["x/network-guard"] } };',
      },
      unguarded: {
        "package.json": manifest,
        "vitest.config.ts": "export default { test: {} };",
      },
      noconfig: { "package.json": manifest },
    });
    const errors = checkNetworkGuard(dir);
    expect(errors).toHaveLength(2);
    expect(errors.join("\n")).toContain("unguarded");
    expect(errors.join("\n")).toContain("noconfig");
  });

  it("AC-5: every real package loads the network guard", () => {
    expect(checkNetworkGuard(packagesDir)).toEqual([]);
  });

  it("AC-8: cleanEnv is defined only in test-utils", () => {
    const dir = fakePackages({
      "test-utils": { "src/env.ts": "export function cleanEnv() {}" },
      other: { "src/copy.ts": "export const cleanEnv = () => ({});" },
    });
    expect(checkCleanEnvSource(dir)).toEqual([expect.stringContaining("other/src/copy.ts")]);
    expect(checkCleanEnvSource(packagesDir)).toEqual([]);
  });

  it("AC-8: no package imports from packages/harness", () => {
    const dir = fakePackages({
      harness: { "src/a.ts": "export const a = 1;" },
      bad: { "src/b.ts": 'import { a } from "@ai-bootstrap/harness";\n' },
      worse: { "test/c.ts": 'import { a } from "../../harness/src/a.js";\n' },
    });
    const errors = checkNoHarnessImports(dir);
    expect(errors).toHaveLength(2);
    expect(errors.join("\n")).toContain("bad/src/b.ts");
    expect(errors.join("\n")).toContain("worse/test/c.ts");
    expect(checkNoHarnessImports(packagesDir)).toEqual([]);
  });
});
