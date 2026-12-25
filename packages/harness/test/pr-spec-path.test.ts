import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { repoRoot } from "../src/repo.js";

interface SpecLineCase {
  name: string;
  body: string;
  exit: 0 | 1;
  /** For exit 0: the path printed on stdout. */
  stdout?: string;
  /** For exit 1: text the `pr-spec-path:` line must contain. */
  reason?: string;
  note: string;
}

const fixturesDir = join(import.meta.dirname, "fixtures/pr-loop");
const cases = JSON.parse(
  readFileSync(join(fixturesDir, "spec-lines.json"), "utf8"),
) as SpecLineCase[];

/** The paths the spec's AC-3 lists as breaking the pattern. */
const BAD_PATTERN_PATHS = [
  "docs/specs/../../etc/passwd.md",
  "/abs/docs/specs/x.md",
  "docs/specs/x.md; rm -rf /",
  "docs/specs/_template.md",
  "docs/specs/X.md",
];

const SPEC_PATTERN = /^docs\/specs\/[a-z0-9]+(-[a-z0-9]+)*\.md$/;

/** `Spec:` lines of a body, split the way the spec says (`\n` or `\r\n`). */
const specLines = (body: string) => body.split(/\r?\n/).filter((l) => /^Spec: /.test(l));

describe("pr-loop", () => {
  /**
   * A minimal copy: the script and `docs/specs/`. Not `copyRepo()`, which needs
   * `.git` and fails when `pnpm check` runs inside an e2e drill's copy.
   */
  let dir: string | undefined;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "pr-spec-path-"));
    mkdirSync(join(dir, "scripts"));
    cpSync(join(repoRoot, "scripts/pr-spec-path.mjs"), join(dir, "scripts/pr-spec-path.mjs"));
    cpSync(join(repoRoot, "docs/specs"), join(dir, "docs/specs"), { recursive: true });
  });
  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  /** Runs the script in the temp copy with `body` in `PR_BODY`. */
  const run = (body: string) =>
    spawnSync(process.execPath, ["scripts/pr-spec-path.mjs"], {
      cwd: dir,
      env: { ...cleanEnv(), PR_BODY: body },
      encoding: "utf8",
    });

  for (const c of cases) {
    it(`AC-3: ${c.name} -> exit ${c.exit}`, () => {
      const result = run(c.body);
      const detail = `${c.note}\nstdout: ${JSON.stringify(result.stdout)}\nstderr: ${JSON.stringify(result.stderr)}`;
      expect(result.status, detail).toBe(c.exit);
      if (c.exit === 0) {
        expect(result.stdout.trim(), detail).toBe(c.stdout);
        return;
      }
      const lines = result.stderr.split(/\r?\n/).filter((l) => l.trim() !== "");
      expect(lines, `exactly one stderr line\n${detail}`).toHaveLength(1);
      expect(lines[0], detail).toMatch(/^pr-spec-path:/);
      expect(lines[0], detail).toContain(c.reason);
      expect(result.stdout.trim(), `no path on stdout after a failure\n${detail}`).toBe("");
    });
  }

  it("AC-3: the spec-lines fixture covers every case the spec lists", () => {
    for (const c of cases) {
      expect(c.exit === 0 ? c.stdout : c.reason, `${c.name}: stdout or reason`).toBeTruthy();
    }

    const valid = cases.filter((c) => c.exit === 0);
    const lf = valid.find((c) => !c.body.includes("\r\n"));
    const crlf = valid.find((c) => c.body.includes("\r\n"));
    expect(lf, "a valid body with \\n line endings").toBeDefined();
    expect(crlf, "the same body with \\r\\n line endings").toBeDefined();
    expect(crlf?.body.split("\r\n").join("\n"), "the CRLF case is the valid body").toBe(lf?.body);
    for (const c of valid) {
      expect(specLines(c.body), c.name).toEqual([`Spec: ${c.stdout}`]);
      expect(existsSync(join(repoRoot, c.stdout ?? "")), `${c.name}: spec exists`).toBe(true);
    }

    const failures = cases.filter((c) => c.exit === 1);
    expect(
      failures.some((c) => c.reason === "line in the PR body" && specLines(c.body).length === 0),
      "a body with no Spec: line",
    ).toBe(true);
    expect(
      failures.some((c) => c.reason === "more than one" && specLines(c.body).length === 2),
      "a body with two Spec: lines",
    ).toBe(true);

    const patternPaths = failures
      .filter((c) => c.reason === "pattern")
      .flatMap((c) => specLines(c.body).map((l) => l.slice("Spec: ".length)));
    expect(patternPaths).toEqual(expect.arrayContaining(BAD_PATTERN_PATHS));
    for (const path of patternPaths) expect(path, "breaks the pattern").not.toMatch(SPEC_PATTERN);

    const missing = failures.filter((c) => c.reason === "missing");
    expect(missing.length, "a well-formed path to a missing spec").toBeGreaterThan(0);
    for (const c of missing) {
      const [line] = specLines(c.body);
      const path = line?.slice("Spec: ".length) ?? "";
      expect(path, c.name).toMatch(SPEC_PATTERN);
      expect(existsSync(join(repoRoot, path)), `${c.name}: ${path} does not exist`).toBe(false);
    }
  });
});
