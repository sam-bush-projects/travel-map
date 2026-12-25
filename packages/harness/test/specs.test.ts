import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { format, resolveConfig } from "prettier";
import { afterEach, describe, expect, it } from "vitest";
import { sectionText } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";
import { checkSpecIndex } from "../src/specs.js";

const read = (path: string): string => readFileSync(join(repoRoot, path), "utf8");
const README = "docs/specs/README.md";

const tmpDirs: string[] = [];
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function tmp(): string {
  const dir = mkdtempSync(join(tmpdir(), "specs-"));
  tmpDirs.push(dir);
  return dir;
}

const slugOf = (line: string): string | undefined => /^\| \[([^\]]+)\]\(/.exec(line)?.[1];

/** checkSpecIndex() on a copy of docs/specs whose Index rows were changed by `edit`. */
function checkEdited(edit: (rows: string[]) => void): string[] {
  const dir = tmp();
  cpSync(join(repoRoot, "docs/specs"), dir, { recursive: true });
  const lines = read(README).split("\n");
  const first = lines.findIndex((l) => slugOf(l) !== undefined);
  const rows = lines.filter((l) => slugOf(l) !== undefined);
  const count = rows.length;
  edit(rows);
  lines.splice(first, count, ...rows);
  writeFileSync(join(dir, "README.md"), lines.join("\n"));
  return checkSpecIndex(dir);
}

/** A SHA-256 repo whose `main` has the real spec index, with one commit per added row. */
function indexRepo() {
  const dir = tmp();
  const id = ["user.name=t", "user.email=t@example.com", "commit.gpgsign=false"];
  const opts = { cwd: dir, env: cleanEnv(), encoding: "utf8" } as const;
  const run = (...args: string[]) =>
    spawnSync("git", [...id.flatMap((c) => ["-c", c]), ...args], opts);
  const git = (...args: string[]): void => {
    const r = run(...args);
    expect(r.status, `git ${args.join(" ")}: ${r.stderr}`).toBe(0);
  };
  const commit = (text: string): void => {
    writeFileSync(join(dir, README), text);
    git("add", README);
    git("commit", "-q", "--no-verify", "-m", "index");
  };
  git("init", "-q", "-b", "main", "--object-format=sha256");
  mkdirSync(join(dir, "docs/specs"), { recursive: true });
  commit(read(README));

  /** Branch off `main`, insert the row at its place (no re-sorting), format, commit. */
  const addRow = async (branch: string, slug: string): Promise<void> => {
    git("checkout", "-q", "-b", branch, "main");
    const lines = read(README).split("\n");
    let at = lines.findIndex((l) => (slugOf(l) ?? "") > slug);
    if (at === -1) at = lines.findLastIndex((l) => slugOf(l) !== undefined) + 1;
    lines.splice(at, 0, `| [${slug}](${slug}.md) | harness | root | draft |`);
    const config = await resolveConfig(join(repoRoot, README));
    commit(await format(lines.join("\n"), { ...config, parser: "markdown" }));
  };
  const merge = (a: string, b: string) => run("merge-tree", "--write-tree", a, b);
  return { addRow, merge };
}

describe("conflict-autofix", () => {
  it("AC-6: the real index passes, and two swapped rows fail naming both slugs", () => {
    expect(checkSpecIndex(join(repoRoot, "docs/specs"))).toEqual([]);
    let pair: (string | undefined)[] = [];
    const errors = checkEdited((rows) => {
      pair = [slugOf(rows[0]!), slugOf(rows[1]!)];
      [rows[0], rows[1]] = [rows[1]!, rows[0]!];
    });
    expect(errors).toEqual([
      `docs/specs/README.md: Index rows must be in slug order (${pair[0]} before ${pair[1]})`,
    ]);
  });

  it("AC-6: a padded row fails, naming the row", () => {
    let slug = "";
    const errors = checkEdited((rows) => {
      slug = slugOf(rows[1]!)!;
      rows[1] = rows[1]!.replace(/ \|$/, "    |");
    });
    expect(errors).toEqual([expect.stringContaining(slug)]);
  });

  it("AC-7: two branches that add rows apart from each other merge cleanly", async () => {
    const { addRow, merge } = indexRepo();
    // Longer than every listed slug: a realigned table would rewrite every row.
    await addRow("a", "aardvark-triage-for-flaky-integration-tests");
    await addRow("b", "zebra-crossing");
    await addRow("c", "zebra-stripes");

    const apart = merge("a", "b");
    expect(apart.status, apart.stdout).toBe(0);
    // Control: the same gap still conflicts, so the merge above is a real test.
    expect(merge("b", "c").status).toBe(1);
  });

  it("AC-7: the README Workflow and write-spec step 9 say in slug order", () => {
    expect(sectionText(read(README), "Workflow")).toContain("in slug order");
    const step9 = sectionText(read(".claude/skills/write-spec/SKILL.md"), "Steps")
      .split("\n")
      .find((l) => l.startsWith("9. "));
    expect(step9).toContain("in slug order");
  });
});
