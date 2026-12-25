import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { sectionText } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

const SCRIPT = join(repoRoot, "scripts/review-verdicts.mjs");
const LIST = ".github/security-paths.txt";
const PATTERNS = "# sensitive\n\nscripts/**\n**/auth/**\nsecret/**\n";
const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

const tmpDirs: string[] = [];
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A temp repo on branch `work`, whose base commit is `main` and `origin/main`. */
function makeRepo(list: string | null = PATTERNS) {
  const dir = mkdtempSync(join(tmpdir(), "review-verdicts-"));
  tmpDirs.push(dir);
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
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    git("add", "-A");
    git("commit", "-q", "--no-verify", "--allow-empty", "-m", "change");
  };
  git("init", "-q", "-b", "main", "--object-format=sha256");
  commit({ "scripts/tool.mjs": "export const tool = 1;\n", ...(list && { [LIST]: list }) });
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  git("switch", "-q", "--no-track", "-c", "work");
  return { dir, git, commit };
}

const run = (dir: string, ...args: string[]) => {
  expect(existsSync(SCRIPT), "scripts/review-verdicts.mjs exists").toBe(true);
  const options = { cwd: dir, env: cleanEnv(), encoding: "utf8" } as const;
  return spawnSync(process.execPath, [SCRIPT, ...args], options);
};

const required = (paths: string) => `review-verdicts: security review required: ${paths}\n`;
const NOT_NEEDED = "review-verdicts: security review not needed\n";
type Repo = ReturnType<typeof makeRepo>;

describe("review-verdicts", () => {
  it.each<[string, (repo: Repo) => void, string]>([
    [
      "a listed path",
      (r) => r.commit({ "src/auth/login.ts": "x\n" }),
      required("src/auth/login.ts"),
    ],
    [
      "a rename out of a listed path",
      (r) => {
        mkdirSync(join(r.dir, "lib"));
        r.git("mv", "scripts/tool.mjs", "lib/tool.mjs");
        r.commit({});
      },
      required("scripts/tool.mjs"),
    ],
    ["only other files", (r) => r.commit({ "src/a.ts": "x\n" }), NOT_NEEDED],
    [
      "only Markdown and tests",
      (r) =>
        r.commit({
          "scripts/README.md": "x\n",
          "src/auth/login.test.ts": "x\n",
          "src/auth/login.spec.ts": "x\n",
        }),
      NOT_NEEDED,
    ],
    [
      "a listed path changed on main only, after the branch point",
      (r) => {
        r.commit({ "src/a.ts": "x\n" });
        r.git("switch", "-q", "main");
        r.commit({ "scripts/later.mjs": "x\n" });
        r.git("update-ref", "refs/remotes/origin/main", "HEAD");
        r.git("switch", "-q", "work");
      },
      NOT_NEEDED,
    ],
  ])("AC-1: %s; exit 0", (_name, change, stdout) => {
    const repo = makeRepo();
    change(repo);
    // Once with the default base (origin/main), once with --base.
    for (const args of [[], ["--base", "main"]]) {
      const r = run(repo.dir, ...args);
      expect(r.stdout, r.stderr).toBe(stdout);
      expect(r.status, "exit code").toBe(0);
    }
  });

  it("AC-1: a list the base does not have yet is used; exit 0", () => {
    const { dir, commit } = makeRepo(null);
    commit({ [LIST]: PATTERNS, "scripts/new.mjs": "x\n" });
    const r = run(dir);
    expect(r.stdout, r.stderr).toBe(required("scripts/new.mjs"));
    expect(r.status, "exit code").toBe(0);
  });

  it("AC-2: a pattern the branch removes still requires the review", () => {
    const { dir, commit } = makeRepo();
    commit({ [LIST]: "scripts/**\n", "secret/key.ts": "x\n" });
    const r = run(dir);
    expect(r.stdout, r.stderr).toBe(required("secret/key.ts"));
    expect(r.status, "exit code").toBe(0);
  });

  it("AC-2: a pattern an earlier commit of the branch removed still counts with a later --base", () => {
    const { dir, commit } = makeRepo();
    commit({ [LIST]: "scripts/**\n" });
    commit({ "secret/key.ts": "x\n" });
    const r = run(dir, "--base", "HEAD~1");
    expect(r.stdout, r.stderr).toBe(required("secret/key.ts"));
  });

  it.each<[string, (repo: Repo) => void, string[]]>([
    [
      "a missing list",
      (r) => {
        r.git("rm", "-q", LIST);
        r.commit({});
      },
      [],
    ],
    ["a list with only comments", (r) => r.commit({ [LIST]: "# nothing\n\n# here\n" }), []],
    ["an unknown base", (r) => r.commit({ "src/a.ts": "x\n" }), ["--base", "no-such-ref"]],
  ])("AC-2: %s gives one review-verdicts: line on stderr; exit 2", (_name, change, args) => {
    const repo = makeRepo();
    change(repo);
    const r = run(repo.dir, ...args);
    expect(r.stderr).toMatch(/^review-verdicts: [^\n]+\n$/);
    expect(r.stdout, "no stdout").toBe("");
    expect(r.status, "exit code").toBe(2);
  });

  it.each<[string, boolean]>([
    [".github/workflows/ci.yml", true],
    [".github/workflows/x.test.yml", true],
    [".claude/hooks/merge-guard.mjs", true],
    ["scripts/pr-queue.mjs", true],
    ["apps/api/src/server.ts", true],
    ["app/api/.well-known/route.ts", true],
    ["src/auth/login.ts", true],
    ["deploy/k8s/web.yaml", true],
    ["Dockerfile", true],
    ["docs/specs/README.md", false],
    ["packages/harness/src/specs.ts", false],
    ["src/auth/login.test.ts", false],
  ])("AC-3: with the repo's own list, %s is sensitive: %s", async (path, sensitive) => {
    const { parsePatterns, sensitivePaths } = (await import(
      join(repoRoot, "scripts/security-paths.mjs")
    )) as {
      parsePatterns: (text: string) => string[];
      sensitivePaths: (paths: string[], patterns: string[]) => string[];
    };
    expect(sensitivePaths([path], parsePatterns(read(LIST)))).toEqual(sensitive ? [path] : []);
  });

  const openPr = () => sectionText(read(".claude/skills/open-pr/SKILL.md"), "Steps");
  const step = (n: number) =>
    openPr()
      .split(/^(?=\d+\. )/m)
      .find((s) => s.startsWith(`${n}. `)) ?? "";

  it.each([7, 11])(
    "AC-4: open-pr step %i reviews security after merging main and before the push",
    (n) => {
      const text = step(n);
      const order = [
        "git merge --no-edit origin/main",
        "pnpm review:verdicts",
        "/security-review",
        "git push origin <branch>",
      ];
      const at = order.map((command) => text.indexOf(command));
      expect(at, `each of ${order.join(", ")} is in step ${n}`).not.toContain(-1);
      expect(at, "in this order").toEqual([...at].sort((a, b) => a - b));
    },
  );

  it("AC-4: open-pr stops on HIGH and MEDIUM findings and only the human accepts one", () => {
    expect(openPr()).toMatch(/HIGH (or|and) MEDIUM finding[^.]*stop/i);
    expect(openPr()).toMatch(/only the human[^.]*\baccept/i);
  });

  it("AC-4: the PR template and open-pr's body have a Security review: line", () => {
    const template = sectionText(read(".github/pull_request_template.md"), "Commands run");
    expect(template).toMatch(/^- Security review:/m);
    expect(step(8)).toMatch(/^ *- Security review:/m);
  });

  it("AC-4: reviewer has the rate-limit check", () => {
    const steps = sectionText(read(".claude/agents/reviewer.md"), "Steps");
    const rule = steps.split("\n").filter((line) => /rate.limit/i.test(line));
    expect(rule.join("\n"), "a blocking rate-limit rule in Steps").toMatch(/blocking/i);
    for (const word of [/public/i, /e-?mail/i, /sign(s someone)?[ -]in/i, /IPv6/]) {
      expect(steps).toMatch(word);
    }
  });

  it("AC-4: the README copy steps and add-package name the list", () => {
    const readme = read("README.md");
    const copySteps = readme.slice(readme.indexOf("### A."), readme.indexOf("### B."));
    expect(copySteps).toContain(LIST);
    expect(sectionText(read(".claude/skills/add-package/SKILL.md"), "Steps")).toContain(LIST);
  });
});
