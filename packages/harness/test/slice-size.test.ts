import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { repoRoot } from "../src/repo.js";

const SCRIPT = join(repoRoot, "scripts/slice-size.mjs");

/** `n` distinct lines, each ending in a newline. */
const lines = (n: number, prefix = "line") =>
  Array.from({ length: n }, (_, i) => `${prefix} ${i + 1}`).join("\n") + "\n";

const tmpDirs: string[] = [];
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/**
 * A temp SHA-256 git repo whose base commit (tagged `base`) holds AGENTS.md (a copy of the
 * real one, for the Limits target and cap, unless `agentsMd` is given), docs/specs/README.md,
 * docs/specs/_template.md and any extra `files`.
 */
function makeRepo(opts: { agentsMd?: string; files?: Record<string, string> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "slice-size-"));
  tmpDirs.push(dir);
  const git = (...args: string[]): string => {
    const r = spawnSync(
      "git",
      [
        "-c",
        "user.name=harness",
        "-c",
        "user.email=harness@example.invalid",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "tag.gpgsign=false",
        ...args,
      ],
      { cwd: dir, env: cleanEnv(), encoding: "utf8" },
    );
    expect(r.status, `git ${args.join(" ")}: ${r.stderr}`).toBe(0);
    return r.stdout.trim();
  };
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  git("init", "-q", "-b", "main", "--object-format=sha256");
  if (opts.agentsMd === undefined)
    copyFileSync(join(repoRoot, "AGENTS.md"), join(dir, "AGENTS.md"));
  else write("AGENTS.md", opts.agentsMd);
  write("docs/specs/README.md", "# Specs\n");
  write("docs/specs/_template.md", "# Template\n");
  const extra = opts.files ?? {};
  for (const [path, text] of Object.entries(extra)) write(path, text);
  git("add", "AGENTS.md", "docs/specs/README.md", "docs/specs/_template.md", ...Object.keys(extra));
  git("commit", "-q", "--no-verify", "-m", "base");
  git("tag", "base");
  return { dir, git, write };
}

const sliceSize = (dir: string, base = "base") => {
  expect(existsSync(SCRIPT), "scripts/slice-size.mjs exists").toBe(true);
  return spawnSync(process.execPath, [SCRIPT, "--base", base], {
    cwd: dir,
    env: cleanEnv(),
    encoding: "utf8",
  });
};

describe("vertical-slices", () => {
  it("AC-7: 50 source lines count; a 3,000-line pnpm-lock.yaml and a 500-line test/fixtures/ file do not; exit 0", () => {
    const { dir, git, write } = makeRepo();
    write("src/a.ts", lines(50, "export const a ="));
    write("pnpm-lock.yaml", lines(3000, "lock:"));
    write("packages/x/test/fixtures/big.json", lines(500, '"fixture":'));
    git("add", "src/a.ts", "pnpm-lock.yaml", "packages/x/test/fixtures/big.json");

    const r = sliceSize(dir);
    expect(r.stderr, "no stderr").toBe("");
    expect(r.stdout).toBe("slice-size: 50 core lines (target 400, cap 600), specs touched: none\n");
    expect(r.status, "exit code").toBe(0);
  });

  // slice-sizing Decisions (2026-12-17): the 450-line case became a 650-line case over the cap.
  it("AC-7: a 650-line source change is over the cap of 600; exit 1", () => {
    const { dir, git, write } = makeRepo();
    write("src/a.ts", lines(650, "export const a ="));
    git("add", "src/a.ts");

    const r = sliceSize(dir);
    expect(r.stdout).toBe(
      "slice-size: 650 core lines (target 400, cap 600), specs touched: none — over cap\n",
    );
    expect(r.status, "exit code").toBe(1);
  });

  it("AC-7: changes to two spec files exit 1 and name both", () => {
    const { dir, git, write } = makeRepo();
    write("docs/specs/a.md", lines(5, "a"));
    write("docs/specs/b.md", lines(5, "b"));
    git("add", "docs/specs/a.md", "docs/specs/b.md");

    const r = sliceSize(dir);
    expect(r.stdout, "one stdout line").toMatch(
      /^slice-size: 10 core lines \(target 400, cap 600\), specs touched: .+ — more than one spec\n$/,
    );
    expect(r.stdout, "names a.md").toContain("a.md");
    expect(r.stdout, "names b.md").toContain("b.md");
    expect(r.status, "exit code").toBe(1);
  });

  it("AC-7: a base ref that does not exist gives one slice-size: line on stderr, nothing on stdout, exit 2", () => {
    const { dir } = makeRepo();
    const r = sliceSize(dir, "no-such-ref");
    expect(r.stdout, "no stdout").toBe("");
    const errLines = r.stderr.trimEnd().split("\n");
    expect(errLines, `exactly one stderr line: ${r.stderr}`).toHaveLength(1);
    expect(errLines[0]).toMatch(/^slice-size: /);
    expect(r.status, "exit code").toBe(2);
  });

  it("AC-7: an untracked (never git-added) 30-line new file is counted", () => {
    const { dir, write } = makeRepo();
    write("src/new.ts", lines(30, "export const n ="));

    const r = sliceSize(dir);
    expect(r.stdout).toBe("slice-size: 30 core lines (target 400, cap 600), specs touched: none\n");
    expect(r.status, "exit code").toBe(0);
  });

  it("AC-7: changes to docs/specs/README.md and docs/specs/_template.md do not count as touching a spec", () => {
    const { dir, write } = makeRepo();
    write("docs/specs/README.md", "# Specs\n\nIndex.\n");
    write("docs/specs/_template.md", "# Template\n\nBody.\n");

    const r = sliceSize(dir);
    expect(r.stdout).toBe("slice-size: 4 core lines (target 400, cap 600), specs touched: none\n");
    expect(r.status, "exit code").toBe(0);
  });
});

/**
 * A Markdown table with a header, a separator row and 20 data rows. `pad` widens every cell
 * (whitespace only) and `dashes` sets the separator width, as Prettier does when it realigns.
 */
function table(pad: number, dashes: number): string {
  const row = (a: string, b: string) => `| ${a.padEnd(pad)} | ${b.padEnd(pad)} |`;
  const sep = `| ${"-".repeat(dashes)} | ${"-".repeat(dashes)} |`;
  const body = Array.from({ length: 20 }, (_, i) => row(`name${i + 1}`, `value${i + 1}`));
  return [row("Name", "Value"), sep, ...body].join("\n") + "\n";
}

/** A minimal AGENTS.md whose Limits table has the target and, unless `cap` is false, the cap. */
function limitsMd(cap = true): string {
  const rows = [
    "| Limit                          | Value | Set in                          |",
    "| ------------------------------ | ----- | ------------------------------- |",
    "| Core lines per slice           | 400   | `packages/harness/src/specs.ts` |",
    ...(cap
      ? ["| Core lines per slice, hard cap | 600   | `scripts/slice-size.mjs`        |"]
      : []),
    "| Acceptance criteria per slice  | 5     | `packages/harness/src/specs.ts` |",
  ];
  return `# AGENTS.md\n\n## Limits\n\n${rows.join("\n")}\n`;
}

describe("slice-sizing", () => {
  it("AC-1: realigning a 20-row Markdown table counts only its separator row (2 core lines); exit 0", () => {
    const { dir, write } = makeRepo({ files: { "docs/table.md": table(10, 3) } });
    write("docs/table.md", table(14, 14));

    const r = sliceSize(dir);
    expect(r.stderr, "no stderr").toBe("");
    expect(r.stdout).toBe("slice-size: 2 core lines (target 400, cap 600), specs touched: none\n");
    expect(r.status, "exit code").toBe(0);
  });

  it("AC-1: a 50-line source change plus the same realignment counts 52; exit 0", () => {
    const { dir, git, write } = makeRepo({ files: { "docs/table.md": table(10, 3) } });
    write("docs/table.md", table(14, 14));
    write("src/a.ts", lines(50, "export const a ="));
    git("add", "src/a.ts");

    const r = sliceSize(dir);
    expect(r.stderr, "no stderr").toBe("");
    expect(r.stdout).toBe("slice-size: 52 core lines (target 400, cap 600), specs touched: none\n");
    expect(r.status, "exit code").toBe(0);
  });

  it("AC-2: a 300-line change is within the target; exit 0", () => {
    const { dir, git, write } = makeRepo({ agentsMd: limitsMd() });
    write("src/a.ts", lines(300, "export const a ="));
    git("add", "src/a.ts");

    const r = sliceSize(dir);
    expect(r.stderr, "no stderr").toBe("");
    expect(r.stdout).toBe(
      "slice-size: 300 core lines (target 400, cap 600), specs touched: none\n",
    );
    expect(r.status, "exit code").toBe(0);
  });

  it("AC-2: a 450-line change is over the target but within the cap; says why under Risks; exit 0", () => {
    const { dir, git, write } = makeRepo({ agentsMd: limitsMd() });
    write("src/a.ts", lines(450, "export const a ="));
    git("add", "src/a.ts");

    const r = sliceSize(dir);
    expect(r.stderr, "no stderr").toBe("");
    expect(r.stdout).toBe(
      "slice-size: 450 core lines (target 400, cap 600), specs touched: none — over target: say why it is one slice under Risks\n",
    );
    expect(r.status, "exit code").toBe(0);
  });

  it("AC-2: a 650-line change is over the cap; exit 1", () => {
    const { dir, git, write } = makeRepo({ agentsMd: limitsMd() });
    write("src/a.ts", lines(650, "export const a ="));
    git("add", "src/a.ts");

    const r = sliceSize(dir);
    expect(r.stdout).toBe(
      "slice-size: 650 core lines (target 400, cap 600), specs touched: none — over cap\n",
    );
    expect(r.stdout, "the over-target suffix is not printed over the cap").not.toContain(
      "over target",
    );
    expect(r.status, "exit code").toBe(1);
  });

  it("AC-2: changes to two spec files exit 1, name both and say more than one spec", () => {
    const { dir, git, write } = makeRepo({ agentsMd: limitsMd() });
    write("docs/specs/a.md", lines(5, "a"));
    write("docs/specs/b.md", lines(5, "b"));
    git("add", "docs/specs/a.md", "docs/specs/b.md");

    const r = sliceSize(dir);
    expect(r.stdout).toBe(
      "slice-size: 10 core lines (target 400, cap 600), specs touched: docs/specs/a.md, docs/specs/b.md — more than one spec\n",
    );
    expect(r.status, "exit code").toBe(1);
  });

  it("AC-2: a Limits table without the cap row gives one slice-size: line on stderr, nothing on stdout, exit 2", () => {
    const { dir, git, write } = makeRepo({ agentsMd: limitsMd(false) });
    write("src/a.ts", lines(10, "export const a ="));
    git("add", "src/a.ts");

    const r = sliceSize(dir);
    expect(r.stdout, "no stdout").toBe("");
    const errLines = r.stderr.trimEnd().split("\n");
    expect(errLines, `exactly one stderr line: ${r.stderr}`).toHaveLength(1);
    expect(errLines[0]).toMatch(/^slice-size: /);
    expect(r.status, "exit code").toBe(2);
  });
});
