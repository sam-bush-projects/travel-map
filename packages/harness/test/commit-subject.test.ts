import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterAll, describe, expect, it } from "vitest";
import { sectionText } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

type Kind = "commit" | "title";
type Result = { ok: true } | { ok: false; reason: string };

const script = join(repoRoot, "scripts/commit-subject.mjs");

/** The module under test. Loaded per test, so each test fails on its own. */
const load = async () =>
  (await import(pathToFileURL(script).href)) as {
    checkSubject: (subject: string, kind: Kind) => Result;
  };

const TYPES = [
  "feat",
  "fix",
  "docs",
  "chore",
  "refactor",
  "test",
  "ci",
  "build",
  "perf",
  "style",
  "revert",
];

/** A valid subject of exactly `length` characters. */
const subjectOfLength = (length: number) => "feat: ".padEnd(length, "x");

/** The reason `subject` is refused; fails the test when it passes. */
async function refusal(subject: string, kind: Kind): Promise<string> {
  const { checkSubject } = await load();
  const result = checkSubject(subject, kind);
  expect(result.ok, `${kind} ${JSON.stringify(subject)} is refused`).toBe(false);
  return result.ok ? "" : result.reason;
}

describe("commit-conventions", () => {
  const dir = mkdtempSync(join(tmpdir(), "commit-subject-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  /** Runs the CLI from the repo root. */
  const cli = (...args: string[]) =>
    spawnSync(process.execPath, ["scripts/commit-subject.mjs", ...args], {
      cwd: repoRoot,
      env: cleanEnv(),
      encoding: "utf8",
    });

  /** A commit message file holding `text`. */
  function messageFile(name: string, text: string): string {
    const path = join(dir, name);
    writeFileSync(path, text);
    return path;
  }

  const detail = (r: ReturnType<typeof cli>) =>
    `status: ${r.status}\nstdout: ${JSON.stringify(r.stdout)}\nstderr: ${JSON.stringify(r.stderr)}`;

  /** Checks a run that exited `status` with exactly one `commit-subject:` stderr line. */
  function expectOneLine(result: ReturnType<typeof cli>, status: number): string {
    expect(result.status, detail(result)).toBe(status);
    const lines = result.stderr.split(/\r?\n/).filter((l) => l.trim() !== "");
    expect(lines, `exactly one stderr line\n${detail(result)}`).toHaveLength(1);
    expect(lines[0], detail(result)).toMatch(/^commit-subject: /);
    return lines[0] ?? "";
  }

  it("AC-1: typed, scoped and breaking commit subjects pass, and so do git's own subjects", async () => {
    const { checkSubject } = await load();
    const good = [
      "feat: add x",
      "fix(harness): y",
      "feat!: drop z",
      "docs(specs): w (slug 1/2)",
      "Merge branch 'main' into x",
      'Revert "feat: x"',
      "fixup! feat: x",
      "squash! feat: x",
      "amend! feat: x",
      // Every allowed type, a scope with digits and `-`, and `!` after a scope.
      ...TYPES.map((type) => `${type}: x`),
      "refactor(retro-collect-2)!: Keep the summary's case unchecked",
      // Exactly the limit, and an exempt subject over it.
      subjectOfLength(72),
      `Merge branch '${"x".repeat(80)}' into main`,
    ];
    for (const subject of good) {
      expect(checkSubject(subject, "commit"), JSON.stringify(subject)).toEqual({ ok: true });
    }
  });

  it("AC-2: a bad commit subject is refused with a reason naming the rule", async () => {
    const format = /type|format|<summary>/i;
    expect(await refusal("Add the template-sync spec", "commit")).toMatch(format);
    expect(await refusal("feat:no space", "commit")).toMatch(/space|format|<summary>/i);
    expect(await refusal("feat: ", "commit")).toMatch(/summary|empty|format/i);
    expect(await refusal("feat(Harness): x", "commit")).toMatch(/scope|format|<summary>/i);
    expect(await refusal("feat(): x", "commit")).toMatch(/scope|format|<summary>/i);
    expect(await refusal(subjectOfLength(73), "commit")).toContain("72");
  });

  it("AC-2: an unknown type is refused with a reason listing the allowed types", async () => {
    const reason = await refusal("feature: x", "commit");
    for (const type of TYPES) {
      expect(reason, `reason lists ${type}`).toMatch(new RegExp(`\\b${type}\\b`));
    }
  });

  it("AC-2: a PR title gets no exemption; 100 characters pass and 101 fail", async () => {
    await refusal("Merge my changes", "title");
    await refusal("fixup! feat: x", "title");
    await refusal('Revert "feat: x"', "title");
    expect(await refusal(subjectOfLength(101), "title")).toContain("100");
    const { checkSubject } = await load();
    expect(checkSubject(subjectOfLength(100), "title")).toEqual({ ok: true });
    expect(checkSubject("feat(harness): check PR titles", "title")).toEqual({ ok: true });
  });

  it("AC-3: --file exits 1 with one commit-subject: line when the first real line is bad", () => {
    const path = messageFile(
      "bad",
      "# Please enter the commit message.\n\n#\n   \nAdd a thing\n\nfeat: in the body\n",
    );
    const line = expectOneLine(cli("--file", path), 1);
    expect(line).toMatch(/: "Add a thing"$/);
  });

  it("AC-3: --file exits 0 for a good message after comments and blanks", () => {
    const path = messageFile("good", "# comment\n\nfeat: add x\n\nBad body line\n# more\n");
    const result = cli("--file", path);
    expect(result.status, detail(result)).toBe(0);
    expect(result.stderr, detail(result)).toBe("");
  });

  it("AC-3: --file exits 1 for a message with no subject line", () => {
    expectOneLine(cli("--file", messageFile("empty", "# only a comment\n\n")), 1);
  });

  it("AC-3: --title checks a PR title: exit 0 on a pass, exit 1 with one line on a fail", () => {
    const good = cli("--title", "chore: try a good title");
    expect(good.status, detail(good)).toBe(0);
    expect(good.stderr, detail(good)).toBe("");

    const line = expectOneLine(cli("--title", "Try a bad title"), 1);
    expect(line).toMatch(/: "Try a bad title"$/);
    // A title is not a message file: no exemption.
    expectOneLine(cli("--title", "Merge my changes"), 1);
  });

  it("AC-3: no argument, a flag with no value or an unreadable --file exits 2", () => {
    expectOneLine(cli(), 2);
    expectOneLine(cli("--file"), 2);
    expectOneLine(cli("--title"), 2);
    expectOneLine(cli("--file", join(dir, "does-not-exist")), 2);
    // A directory exists but cannot be read as a file.
    expectOneLine(cli("--file", dir), 2);
  });

  it("AC-4: package.json installs a commit-msg hook that runs the module on the message file", () => {
    const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
      "simple-git-hooks": Record<string, string>;
    };
    expect(pkg["simple-git-hooks"]["commit-msg"]).toBe(
      'node scripts/commit-subject.mjs --file "$1"',
    );
  });

  it("AC-4: AGENTS.md Conventions names the format and Learning loop the follow-up match after a type prefix", () => {
    const agentsMd = readFileSync(join(repoRoot, "AGENTS.md"), "utf8");
    const conventions = sectionText(agentsMd, "Conventions");
    expect(conventions).toMatch(/<type>\S*<scope>\S*: <summary>/);
    expect(conventions).toContain("scripts/commit-subject.mjs");

    const loop = sectionText(agentsMd, "Learning loop");
    expect(loop).toContain("follow-up");
    expect(loop).toMatch(/record/i);
    expect(loop).toMatch(/<type>|prefix/i);
  });
});
