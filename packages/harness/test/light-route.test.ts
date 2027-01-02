import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { sectionText } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";
import { checkSpecSlices } from "../src/specs.js";

const SCRIPT = join(repoRoot, "scripts/slice-size.mjs");
const LIST = ".github/security-paths.txt";
const PATTERNS = "scripts/**\nsecret/**\n";
const LIGHT_ROW = "| Core lines per slice, light route | 200 |\n";
const LIMITS = `## Limits\n\n| Limit | Value |\n| --- | --- |\n| Core lines per slice | 400 |
| Core lines per slice, hard cap | 600 |\n| Acceptance criteria per slice | 5 |\n${LIGHT_ROW}`;
const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

const tmpDirs: string[] = [];
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const tmp = () => {
  const dir = mkdtempSync(join(tmpdir(), "light-route-"));
  tmpDirs.push(dir);
  return dir;
};
const write = (dir: string, path: string, text: string) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};

/** The errors for a one-slice spec; `route` undefined means the table has no Route column. */
function slicesErrors(route: string | undefined, lines: number, limits = LIMITS) {
  const dir = tmp();
  const extra = (cell: string) => (route === undefined ? "" : ` ${cell} |`);
  const table = `| # | ACs | What ships | Est. core lines |${extra("Route")}
| - | - | - | - |${extra("-")}\n| 1 | AC-1 | Walking skeleton: x. | ${lines} |${extra(route ?? "")}`;
  write(dir, "x.md", `## Acceptance criteria\n\n- **AC-1:** x\n\n## Slices\n\n${table}\n`);
  return checkSpecSlices(dir, limits);
}

/** A temp repo on branch `work`, whose base commit is `main` and `origin/main`. */
function makeRepo({ agents = LIMITS, list = PATTERNS as string | null } = {}) {
  const dir = tmp();
  const git = (...args: string[]) => {
    const config = ["user.name=h", "user.email=h@example.invalid", "commit.gpgsign=false"];
    const r = spawnSync("git", [...config.flatMap((c) => ["-c", c]), ...args], {
      cwd: dir,
      env: cleanEnv(),
      encoding: "utf8",
    });
    expect(r.status, `git ${args.join(" ")}: ${r.stderr}`).toBe(0);
  };
  const commit = (files: Record<string, string>) => {
    for (const [path, text] of Object.entries(files)) write(dir, path, text);
    git("add", "-A");
    git("commit", "-q", "--no-verify", "-m", "change");
  };
  git("init", "-q", "-b", "main", "--object-format=sha256");
  commit({
    "AGENTS.md": agents,
    "scripts/tool.mjs": "export const tool = 1;\n",
    ...(list !== null && { [LIST]: list }),
  });
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  git("switch", "-q", "--no-track", "-c", "work");
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, env: cleanEnv(), encoding: "utf8" });
  return { commit, run, write: (path: string, text: string) => write(dir, path, text) };
}
type Repo = ReturnType<typeof makeRepo>;

const source = (n: number) => "export {};\n".repeat(n);
const line = (n: number, tail = "", specs = "none") =>
  `slice-size: ${n} core lines (target 400, cap 600), specs touched: ${specs}${tail}\n`;

const skill = () => read(".claude/skills/implement-spec/SKILL.md");
/** Text without backticks, bold or line breaks, so patterns match across wrapping. */
const plain = (text: string) => text.replace(/[`*]/g, "").replace(/\s+/g, " ");
const light = () => {
  const section = sectionText(skill(), "Light route");
  expect(section.trim(), "implement-spec has a `## Light route` section").not.toBe("");
  return section;
};

describe("light-route", () => {
  it("AC-1: no Route column, an empty cell, full, and light at the limit pass", () => {
    for (const route of [undefined, "", "full"]) expect(slicesErrors(route, 300)).toEqual([]);
    expect(slicesErrors("light", 200)).toEqual([]);
  });

  it("AC-1: light over the limit, and any other Route value, are errors that name them", () => {
    const over = "x.md: slice 1: 201 core lines (light route limit 200)";
    expect(slicesErrors("light", 201)).toEqual([over]);
    const unknown = 'x.md: slice 1: unknown route "fast" (light or full)';
    expect(slicesErrors("fast", 100)).toEqual([unknown]);
  });

  it("AC-1: a light slice with no light-route limit is reported; a full one is not", () => {
    const limits = LIMITS.replace(LIGHT_ROW, "");
    expect(slicesErrors("full", 300, limits)).toEqual([]);
    expect(slicesErrors("light", 100, limits).join("\n")).toMatch(/light route/i);
  });

  it("AC-2: 200 core lines and no sensitive path exit 0 with light route ok", () => {
    const repo = makeRepo();
    repo.write("src/a.ts", source(200));
    const r = repo.run("--light");
    expect(r.stdout, r.stderr).toBe(line(200, " — light route ok"));
    expect(r.status).toBe(0);
  });

  it("AC-2: 201 lines exit 1 over the light limit; without --light nothing changes", () => {
    const repo = makeRepo();
    repo.write("src/a.ts", source(201));
    const before = repo.run();
    expect([before.stdout, before.status], before.stderr).toEqual([line(201), 0]);
    const r = repo.run("--light");
    expect(r.stdout, r.stderr).toBe(line(201, " — over light limit 200"));
    expect(r.status).toBe(1);
  });

  it.each<[string, (repo: Repo) => void, string, string[]?]>([
    ["a changed file", (r) => r.write("scripts/tool.mjs", "changed\n"), "scripts/tool.mjs"],
    ["an untracked file", (r) => r.write("scripts/new.mjs", "x\n"), "scripts/new.mjs"],
    [
      "a whitespace-only change",
      (r) => r.write("scripts/tool.mjs", "export  const tool = 1;\n"),
      "scripts/tool.mjs",
    ],
    [
      "a path the branch unlisted",
      (r) => r.commit({ [LIST]: "scripts/**\n", "secret/key.ts": "x\n" }),
      "secret/key.ts",
    ],
    [
      "a path unlisted before a later --base",
      (r) => {
        r.commit({ [LIST]: "scripts/**\n" });
        r.commit({ "secret/key.ts": "x\n" });
      },
      "secret/key.ts",
      ["--base", "HEAD~1"],
    ],
  ])("AC-2: %s is sensitive: exit 1, named", (_name, change, path, args = []) => {
    const repo = makeRepo();
    change(repo);
    const r = repo.run("--light", ...args);
    expect(r.stdout, r.stderr).toContain(` — sensitive: ${path}\n`);
    expect(r.stdout).not.toContain("light route ok");
    expect(r.status).toBe(1);
  });

  it("AC-2: too big and sensitive prints both reasons", () => {
    const repo = makeRepo();
    repo.write("src/a.ts", source(200));
    repo.write("scripts/new.mjs", "x\n");
    const r = repo.run("--light");
    expect(r.stdout, r.stderr).toBe(
      line(201, " — over light limit 200 — sensitive: scripts/new.mjs"),
    );
    expect(r.status).toBe(1);
  });

  it("AC-2: two specs exit 1 without light route ok", () => {
    const repo = makeRepo();
    repo.write("docs/specs/a.md", "a\n");
    repo.write("docs/specs/b.md", "b\n");
    const r = repo.run("--light");
    const specs = "docs/specs/a.md, docs/specs/b.md";
    expect(r.stdout, r.stderr).toBe(line(2, " — more than one spec", specs));
    expect(r.status).toBe(1);
  });

  it.each<[string, Parameters<typeof makeRepo>[0], RegExp]>([
    ["limit", { agents: LIMITS.replace(LIGHT_ROW, "") }, /light route/i],
    ["list", { list: null }, /security-paths/],
  ])("AC-2: a missing %s exits 2 with --light only", (_name, options, reason) => {
    const repo = makeRepo(options);
    expect(repo.run().status, "without --light").toBe(0);
    const r = repo.run("--light");
    expect(r.stderr).toMatch(/^slice-size: [^\n]*\n$/);
    expect(r.stderr).toMatch(reason);
    expect([r.stdout, r.status]).toEqual(["", 2]);
  });

  it("AC-2: AGENTS.md Limits sets the light route at 200 core lines", () => {
    expect(read("AGENTS.md")).toMatch(/^\| Core lines per slice, light route +\| 200 /m);
  });

  it("AC-3: the Light route section has the seven steps in order", () => {
    const steps = light()
      .split(/^(?=\d+\. )/m)
      .filter((s) => /^\d+\. /.test(s))
      .map((s) => plain(s.split(/\n(?=- |\n\S)/)[0] ?? ""));
    expect(steps).toHaveLength(7);
    const expected = [
      [/step 1\b/i],
      [/docs\/specs/, /AC-n/, /fail/i],
      [/pnpm refactor:check --start/],
      [/pnpm check/],
      [/pnpm refactor:check <tree>/],
      [/pnpm slice:size --light/],
      [/step 9\b/i, /reviewer/, /open-pr/],
    ];
    expected.forEach((patterns, i) => {
      for (const pattern of patterns) expect(steps[i], `step ${i + 1}`).toMatch(pattern);
    });
    expect(steps.join(" ")).not.toMatch(
      /\brun (the )?(planner|test-writer|implementer|refactorer)/i,
    );
  });

  it("AC-3: only the reviewer runs, with its inputs and rounds, then --light again and the handoff", () => {
    const text = plain(light());
    expect(text).toMatch(/no (other )?(sub)?agent|only (the )?reviewer/i);
    expect(text).toMatch(/only the spec path and (the )?base ref/i);
    expect(text).toMatch(/\b2 review rounds/i);
    expect(text).toMatch(/(step 6|--light)[^.]*again|again[^.]*(step 6|--light)/i);
    expect(text).toMatch(/after the last edit[^.]*commit/i);
    expect(text).toMatch(/handoff[^.]*always|always[^.]*handoff/i);
  });

  it("AC-3: light slices are sent to the section; others run the five agents, and plan if unplanned", () => {
    const steps = sectionText(skill(), "Steps");
    expect(steps, "Steps points light slices to Light route").toMatch(/Light route/i);
    expect(plain(steps)).toMatch(/full, empty or no such column: go on with step 2/i);
    const order = ["planner", "test-writer", "implementer", "refactorer", "reviewer"].map((agent) =>
      steps.search(new RegExp(`[Rr]un \`${agent}\``)),
    );
    expect(order[0]).toBeGreaterThan(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(plain(skill())).toMatch(/No plan yet[^.]*planner/);
  });

  it("AC-4: a slice that stops qualifying is marked full first and goes on from the right agent", () => {
    const text = plain(light());
    expect(text).toMatch(/full route/i);
    expect(text).toMatch(/no code[^.]*planner|planner[^.]*no code/i);
    expect(text).toMatch(/(otherwise|with code|code (is )?written)[^.]*refactorer/i);
    expect(text).toMatch(/first[^.]*Route[^.]*full|Route[^.]*\bfull\b[^.]*first/i);
    expect(text).toMatch(/rounds[^.]*(don't|do not|never|not) (start again|restart|reset)/i);
    expect(text).toMatch(/(full[^.]*never|never[^.]*full)[^.]*light[^.]*human/i);
  });
});
