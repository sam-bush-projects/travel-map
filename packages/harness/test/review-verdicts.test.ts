import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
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
    ["package.json", true],
    ["packages/x/package.json", true],
    [".npmrc", true],
    ["pnpm-workspace.yaml", true],
    ["pnpm-lock.yaml", false],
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

  it("AC-4: the README work steps and add-package name the list", () => {
    expect(sectionText(read("README.md"), "Work on it")).toContain(LIST);
    expect(sectionText(read(".claude/skills/add-package/SKILL.md"), "Steps")).toContain(LIST);
  });

  /** `--check` on a branch that changes `files`; `body` undefined leaves PR_BODY unset. */
  function check(body: string | undefined, files = ["src/a.ts"], args: string[] = []) {
    const { dir, commit } = makeRepo();
    commit(Object.fromEntries(files.map((file) => [file, "x\n"])));
    const env = cleanEnv();
    delete env.PR_BODY;
    if (body !== undefined) env.PR_BODY = body;
    const options = { cwd: dir, env, encoding: "utf8" } as const;
    const r = spawnSync(process.execPath, [SCRIPT, "--check", ...args], options);
    const output = `${r.stdout}${r.stderr}`;
    // Problem lines: everything but the plain mode's own result line, if --check prints it too.
    const status = /^review-verdicts: security review (not needed|required: [^ ]+(, [^ ]+)*)$/;
    const problems = output.split("\n").filter((line) => line !== "" && !status.test(line));
    return { ...r, output, problems };
  }

  const REVIEWER = "- Reviewer (in session): ";
  const SECURITY = "- Security review: ";
  const section = (...lines: string[]) =>
    ["## Commands run", "", "- `pnpm check` → passed", ...lines, "", "## Risks", "", "None."].join(
      "\n",
    );
  const body = (reviewer = "pass, round 1 of 2", security = "not needed") =>
    section(REVIEWER + reviewer, SECURITY + security);
  const PASSING = [`${REVIEWER}pass`, `${SECURITY}pass`];
  const BLOCKED = `${REVIEWER}blocked MARKER`;
  const docsOnly = ["docs/a.md", "docs/specs/b.md"];
  const notRun = body("not run: only docs changed");

  it.each<[string, string, string[]?]>([
    ["both lines pass", body()],
    ["text follows the verdicts", body("pass, round 2 of 2. Some more text", "pass.")],
    ["the body has CRLF line ends", body().replaceAll("\n", "\r\n")],
    ["a commented-out line repeats one", `${body()}\n<!--\n${REVIEWER}blocked\n-->`],
    ["another section has a verdict line", `${body()}\n${REVIEWER}blocked`],
    ["a code block has a comment", body().replace("- `pnpm", "```sh\n# check\n```\n\n- `pnpm")],
    ["only docs Markdown changed, review not run", notRun, docsOnly],
    ["a ~~~ block has a second line", section("~~~", "```", BLOCKED, "~~~", ...PASSING)],
    ["a longer fence has a second line", section("````", "```", BLOCKED, "````", ...PASSING)],
    [
      "a fence after a bullet has a second line",
      section("- ```", `  ${BLOCKED}`, "  ```", ...PASSING),
    ],
    ["a code block has an unclosed <!--", section("```", "<!--", "```", ...PASSING)],
    ["a line opens with inline code", section("```npm test``` passed", ...PASSING)],
    ["inline code has a <!--", section("- Strips `<!--`", ...PASSING)],
    ["an unclosed fence ends with its bullet", section("- ```", "  x", ...PASSING)],
    ["a list item's code block has a >", section("- ```", "  > x", "  ```", ...PASSING)],
    [
      "a tab-indented block has a second line",
      section("-\t```", `\t${BLOCKED}`, "\t```", ...PASSING),
    ],
    [
      "a bulleted comment has a second line",
      section("- <!--", `  ${BLOCKED}`, "  -->", ...PASSING),
    ],
    ["a --!> ends a comment before the verdicts", section("<!-- a --!>", ...PASSING)],
    [
      "a tag's title is left open below the verdicts",
      section(...PASSING, "", '<div title="', "", "x"),
    ],
    ["a verdict has an HTML tag", body("pass, round 1 of 2. Fixed <details> parsing")],
    ["a comment follows each verdict", section(...PASSING.map((l) => `${l} <!-- <n> -->`))],
    ["a verdict has the word NAME or FINDING", body("pass, round 1 of 2. NAME is now FINDING_ID")],
    ["a verdict ends in the word FINDING", body("pass. Renamed NAME to FINDING")],
  ])("AC-6: exits 0 when %s", (_name, text, files) => {
    const r = check(text, files);
    expect(r.status, r.output).toBe(0);
    expect(r.problems, r.output).toEqual([]);
  });

  const template = read(".github/pull_request_template.md");
  const REV = /reviewer/i;
  const SEC = /security review/i;

  it.each<[string, string, RegExp[], string[]?]>([
    ["an empty description", "", [REV, SEC]],
    ["the unfilled template", template, [REV, SEC]],
    ["no Reviewer line", section(`${SECURITY}pass`), [REV]],
    ["no Security line", section(`${REVIEWER}pass`), [SEC]],
    ["a repeated Reviewer line", section(...PASSING, BLOCKED), [REV]],
    ["a repeated Security line", section(...PASSING, `${SECURITY}pass`), [SEC]],
    ["lines only in a comment", section("<!--", ...PASSING, "-->"), [REV, SEC]],
    ["lines outside Commands run", `## Risks\n\n${REVIEWER}pass\n${SECURITY}pass`, [REV, SEC]],
    ["lines only in a code block", section("```", ...PASSING, "```"), [REV, SEC]],
    ["lines after an unclosed <!--", section("<!--", ...PASSING), [REV, SEC]],
    ["lines in a comment on a bullet", section("- <!--", ...PASSING, "-->"), [REV, SEC]],
    ["lines in a comment in a list item", section("1. x", "   <!--", ...PASSING), [REV, SEC]],
    ["lines in a quoted comment", section("> <!--", ...PASSING.map((l) => `> ${l}`)), [REV, SEC]],
    ["lines after an unclosed quoted <!--", section("> <!--", ...PASSING), [REV, SEC]],
    ["lines after a quoted <!-- in a list item", section("- > <!--", ...PASSING), [REV, SEC]],
    ["lines after 2. <!-- that starts a list", section("x", "", "2. <!--", ...PASSING), [REV, SEC]],
    ["lines after 2. <!-- in a list", section("1. x", "2. <!--", ...PASSING), [REV, SEC]],
    ["lines after 2. <!-- under a rule", section("---", "2. <!--", ...PASSING), [REV, SEC]],
    ["lines after 1. <!-- under a paragraph", section("x", "1. <!--", ...PASSING), [REV, SEC]],
    ["lines after <!-- on a nested bullet", section("- x", "    - <!--", ...PASSING), [REV, SEC]],
    ["lines after a bullet, four spaces, <!--", section("-    <!--", ...PASSING), [REV, SEC]],
    [
      "lines in a code block after a blank line in <div>",
      section("<div>", "", "```", ...PASSING),
      [REV, SEC],
    ],
    [
      "lines in a code block after <pre> ends",
      section("<pre>", "</pre>", "```", ...PASSING),
      [REV, SEC],
    ],
    [
      "lines in a code block after <b> in a paragraph",
      section("", "x", "<b>", "```", ...PASSING),
      [REV, SEC],
    ],
    [
      "lines after an unclosed <!-- in <details>",
      section("<details>", "<!--", "", ...PASSING),
      [REV, SEC],
    ],
    [
      "lines in a comment in <div align>",
      section('<div align="center">', "<!--", ...PASSING, "-->", "</div>"),
      [REV, SEC],
    ],
    [
      "lines in a comment after an apostrophe in <details>",
      section("<details>", "<summary>Sam's</summary>", "<!--", ...PASSING, "-->"),
      [REV, SEC],
    ],
    [
      "lines in a comment after a tag with odd quotes",
      section("<div a=b\" c'>", "<!--", ...PASSING, "-->"),
      [REV, SEC],
    ],
    ["lines after a > in a comment in <div>", section("<div>", "<!-- >", ...PASSING), [REV, SEC]],
    ["lines in a comment that starts with !>", section("<!--!>", ...PASSING, "-->"), [REV, SEC]],
    [
      "lines after a --> that is text, as the comment outlived <details>",
      section("<details>", "<!--", "", "x -->", "", ...PASSING),
      [REV, SEC],
    ],
    [
      "lines after a tag and a --> that is text, as the comment outlived <details>",
      section("<details>", "<!--", "", "<b>x</b> y -->", "", ...PASSING),
      [REV, SEC],
    ],
    [
      "lines after a --> that is text, as the comment outlived its bullet",
      section("- <!--", "", "x --!>", "", ...PASSING),
      [REV, SEC],
    ],
    [
      "lines after a --> in code, as the comment outlived <details>",
      section("<details>", "<!--", "", "```", "<b> -->", "```", ...PASSING),
      [REV, SEC],
    ],
    [
      "lines in a comment after a title left open",
      section('<div title="', "", "x", "", "<!--", ...PASSING, "-->"),
      [REV, SEC],
    ],
    ["lines in <!X", section("<!X", "", ...PASSING), [REV, SEC]],
    ["lines in a tag that stays open", section("<div", ...PASSING), [REV, SEC]],
    ["lines after an empty bullet's <!--", section("-", "  <!--", ...PASSING), [REV, SEC]],
    ["lines after a nine-digit mark's <!--", section("123456789. <!--", ...PASSING), [REV, SEC]],
    [
      "a second line amid inline <!-- and -->",
      section(...PASSING, "- Strips `<!--`", BLOCKED, "- and `-->`"),
      [REV],
    ],
    [
      "a second line after a bullet's unclosed fence",
      section(...PASSING, "- ```", "  x", BLOCKED),
      [REV],
    ],
    [
      "the template's choices, uncommented",
      body("pass, or not run: <reason>", "pass, not needed, or accepted by <name>: <finding>"),
      [REV, SEC],
    ],
    [
      "not needed with a placeholder left",
      body("pass", "not needed, or accepted by <name>: <finding>"),
      [SEC],
    ],
    [
      "open-pr's choices, unfilled",
      body('"pass, round <n> of 2"', "not needed, or accepted by NAME: FINDING"),
      [REV, SEC],
    ],
    ["blocked verdicts", body("blocked MARKER", "blocked MARKER"), [REV, SEC]],
    ["a word that only starts with pass", body("passed", "passing"), [REV, SEC]],
    ["an unfilled round", body("pass, round <n> of 2"), [REV]],
    ["not run with no reason", body("not run:"), [REV], docsOnly],
    ["not run with the placeholder reason", body("not run: <reason>"), [REV], docsOnly],
    ["not run with a reworded placeholder", body("not run: <why>"), [REV], docsOnly],
    ["not run with a quoted placeholder", body("not run: `<why>`"), [REV], docsOnly],
    ["not run with code changed", notRun, [REV], ["docs/a.md", "src/a.ts"]],
    ["not run with Markdown outside docs/", notRun, [REV], ["README.md"]],
    ["not run with a non-Markdown file in docs/", notRun, [REV], ["docs/a.json"]],
  ])("AC-6: exits 1 on %s, one line per problem", (_name, text, expected, files) => {
    const r = check(text, files);
    expect(r.status, r.output).toBe(1);
    expect(r.problems, r.output).toHaveLength(expected.length);
    expected.forEach((name, i) => expect(r.problems[i]).toMatch(name));
    for (const line of r.problems) expect(line).toMatch(/^review-verdicts: /);
    expect(r.output, "no text from the description").not.toContain("MARKER");
  });

  it.each<[string, string[]]>([
    ["a list item's indented unclosed fence", ["- x", "", "  ```", "  x"]],
    ["a list item's code block with a >", ["- ```", "  > x", "  ```"]],
    ["a quote's unclosed fence", ["> ```", "> x"]],
    ["a fence indented like code", ["x", "    ```"]],
    ["a code block with an indented fence", ["```", "    ```", "```"]],
    ["a fence that follows a comment's end", ["<!-- a", "--> ```"]],
    ["an empty comment", ["<!-->"]],
    ["a comment indented like code", ["", "x", "", "    <!--"]],
    ["2. <!-- under a paragraph", ["", "x", "2. <!--"]],
    ["2. <!-- under a list item's paragraph", ["- x", "  2. <!--"]],
    ["a bullet indented like code with <!--", ["", "x", "", "    - <!--"]],
    ["a bullet, five spaces and <!--", ["-     <!--"]],
    ["a ten-digit mark and <!--", ["", "1234567890. <!--"]],
    ["a list item that ends a comment, then a fence", ["- <!--", "- <!-- a -->", "  ```"]],
    ["a quote's code block in a list item", ["- > ```", "  > x"]],
    ["an indented fence after a quote that ends a list", ["- x", "> y", "", "  ```", "  ```"]],
    ["an unclosed fence under an empty bullet", ["-", "  ```"]],
    ["2. and a fence under a paragraph", ["", "x", "2. ```"]],
    ["an empty bullet, a blank line and an indented <!--", ["-", "", "    <!--"]],
    ["an empty bullet, a blank line and an indented fence", ["-", "", "  ```", "```"]],
    ["a quoted empty bullet, a blank line and <!--", ["> -", ">", ">     <!--"]],
    ["a fence right under <div>", ["<div>", "```"]],
    ["a fence right under </DIV>", ["</DIV>", "```"]],
    ["a fence in <details> with a summary", ["<details><summary>x</summary>", "```"]],
    ["a fence after a blank line in <pre>", ["<pre>", "", "```"]],
    ["a fence after a blank line in <?", ["<? >", "", "```"]],
    ["a fence after a blank line in <![CDATA[", ["<![CDATA[ >", "", "```"]],
    ["a fence right under another tag on its own line", ["", '<a href="x" id=y>', "```"]],
    ["a fence right under a tag that ends a quote", ["> x", "<b>", "```"]],
    ["an inline <!-- under <search> in a paragraph", ["", "x", "<search>", "x <!--"]],
    ["an empty bullet, a line of spaces and a fence", ["-", "  ", "  ```"]],
    ["an empty 1., a line of spaces and a fence", ["1.", "   ", "   ```"]],
    ["an empty bullet, two lines of spaces and a fence", ["-", "  ", "  ", "  ```"]],
    ["a bullet with a no-break space and a fence", ["- \u00a0", "", "  ```", "```", "```"]],
    ["<!-- in a tag's title", ['<div title="<!--">', "</div>", ""]],
    ["<!-- in a title with a >", ['<div title="> <!--">', "</div>", ""]],
    ["<!-- in a tag that spans lines", ["<div", 'title="<!--">', "</div>", ""]],
    ["<!-- in a title, closed later on the line", ['<div title="<!--">', "", "x -->", ""]],
    ["<!-- in a tag after a comment", ["<!--", '--> <i title="<!--">', ""]],
    ["<!-- in a tag that follows a comment", ["<div>", "<!--", "--> <i", 'title="<!--">', ""]],
    ["a fence after a blank line in <![cdata[", ["<![cdata[ >", "", "```"]],
    ["<!-- in a tag that spans a blank line", ["<div", "", "<!-- >"]],
    ["<!-- in a title that spans a blank line", ['<div title="', "", '<p> <!-- ">', ""]],
    ["<!-- in a tag after an odd quote", ['<div a=b" > <i t="> <!--">', ""]],
    ["<!-- in an end tag's title", ['</div title="<!--">', ""]],
    ["a tag left open in a list item, then <!-- in a tag", ["- <!X", '> <i t="> <!--">', ""]],
    ["a title left open before a list", ['<div title="', "2. x", "</div>", ""]],
    ["a tag that GitHub shows as text", ["<title x"]],
    ["<!-- in <? ?>", ["<? <!-- ?>", ""]],
    ["<div and a no-break space", ["", "<div\u00a0>", "x <!--"]],
    ["<!x in lower case", ["", "<!x", "x <!--"]],
    ["a comment that --!> ends", ["<!-- a --!>", ""]],
    ["a comment that --!> ends in <div>", ["<div>", "<!-- a", "--!>", ""]],
    ["a comment that --!> ends, then a fence", ["<!-- a --!>", "```"]],
    ["a comment mark and --!> with no -->", ["", "x <!-- a --!>"]],
    ["a comment that outlived <details>, then <div>", ["<details>", "<!--", "", "<div>", "-->"]],
    [
      "a comment that outlived <details>, then --> in a tag",
      ["<details>", "<!--", "", 'x <b title="-->">', ""],
    ],
    [
      "a comment that outlived <details>, then --> in a tag that spans lines",
      ["<details>", "<!--", "", 'x <b title="', '-->">', ""],
    ],
    [
      "a comment that outlived <details>, then a second mark",
      ["<details>", "<!--", "", "x <!-- a --> <!--", ""],
    ],
    ["text like a heading right under <details>", ["<details>", "## Risks"]],
    ["a fence under a list item's unindented line", ["- x", "y", "  ```", "z"]],
  ])("AC-6: a second line after %s counts too; exit 1", (_name, lines) => {
    const r = check(section(...PASSING, ...lines, BLOCKED));
    expect(r.status, r.output).toBe(1);
    expect(r.problems, r.output).toEqual([expect.stringMatching(/more than one "Reviewer/)]);
  });

  it("AC-6: a line repeated in a comment in <div align> does not count; exit 0", () => {
    const r = check(
      section(...PASSING, "", '<div align="center">', "<!--", BLOCKED, "-->", "</div>"),
    );
    expect(r.status, r.output).toBe(0);
  });

  it("AC-6: a line repeated in a quoted comment does not count; exit 0", () => {
    for (const mark of [">", "- >"]) {
      const r = check(section(...PASSING, "", `${mark} <!--`, BLOCKED, "-->"));
      expect(r.status, r.output).toBe(0);
    }
  });

  it.each([
    "* NAME: blocked",
    "+ NAME: blocked",
    "1. NAME: blocked",
    "  - NAME: blocked",
    "> - NAME: blocked",
    "- **NAME:** blocked",
    "- **NAME**: blocked",
    "- [x] NAME: blocked",
    "<b>NAME</b>: blocked",
    "- ~~NAME~~: blocked",
    "- ~~NAME: blocked~~",
    "a. NAME: blocked",
    "- name: blocked",
  ])('AC-6: a second line of each verdict written as "%s" counts too; exit 1', (form) => {
    const second = [REVIEWER, SECURITY].map((line) => {
      const name = line.slice(2, -2);
      return form.replace("NAME", name).replace("name", name.toLowerCase());
    });
    const r = check(section(`${REVIEWER}pass`, `${SECURITY}pass`, ...second));
    expect(r.status, r.output).toBe(1);
    expect(r.problems, r.output).toHaveLength(2);
    expect(r.problems[0]).toMatch(/more than one "Reviewer/);
    expect(r.problems[1]).toMatch(/more than one "Security/);
  });

  it.each([
    "- Secur**ity** review: blocked",
    "- Security re<b>view</b>: blocked",
    "- Security  review : blocked",
    "- Security review\\: blocked",
    "- <Security review: 2 blocked>",
    "- Security <?x?>review: blocked",
    "- Security <![CDATA[x]]>review: blocked",
    "- Security <!X y>review: blocked",
    "- Security <b a=x'>review</b>: blocked",
    "x <!-- a --!> Security review: blocked -->",
    "x \\<!-- Security review: blocked -->",
    'x <b title="<!--">Security review: blocked</b> -->',
    "x <b `y> <!-- Security review: blocked -->`",
    "x </b `> <!-- Security review: blocked -->`",
    'x <b "`"> <!-- Security review: blocked -->`',
    "x <?`> <!-- Security review: blocked --> `",
    "x <!x `y> <!-- Security review: blocked --> `",
    "x <? <!-- ?> Security review: blocked -->",
    "x <!X <!-- > Security review: blocked -->",
    "x <![CDATA[ <!-- ]]> Security review: blocked -->",
    "x <!-- Security review: blocked --->",
    "x <!-- it`s --> `<!--` Security review: blocked and `-->`",
    'x <!-- <b a=" --> ` "> <!-- Security review: blocked -->`',
    "x <https://a.b/`c> `<!-- Security review: blocked -->`",
    "x <a`b@c.de> `<!-- Security review: blocked -->`",
    "x \\``<!-- Security review: blocked -->`",
  ])('AC-6: a second line written as "%s" counts too; exit 1', (second) => {
    const r = check(section(...PASSING, second));
    expect(r.status, r.output).toBe(1);
    expect(r.problems, r.output).toEqual([expect.stringMatching(/more than one "Security/)]);
  });

  it("AC-6: an unset PR_BODY is a usage error; exit 2", () => {
    const r = check(undefined);
    expect(r.output).toMatch(/^review-verdicts: [^\n]*PR_BODY[^\n]*\n$/);
    expect(r.status, r.output).toBe(2);
  });

  it.each(["HEAD~1", "origin/main"])("AC-6: --check refuses --base %s; exit 2", (base) => {
    const r = check(body(), undefined, ["--base", base]);
    expect(r.status, r.output).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toMatch(/^review-verdicts: [^\n]*--check[^\n]*--base[^\n]*\n$/);
  });

  const sensitive = ["scripts/new.mjs", "src/auth/login.ts"];

  it("AC-7: not needed on a sensitive change exits 1 and names the paths", () => {
    const r = check(body("pass", "not needed"), sensitive);
    expect(r.status, r.output).toBe(1);
    expect(r.problems, r.output).toHaveLength(1);
    expect(r.problems[0]).toMatch(/^review-verdicts: .*security review/i);
    for (const path of sensitive) expect(r.problems[0]).toContain(path);
  });

  it.each<[string, number]>([
    ["pass", 0],
    ["accepted by Sam: the token is read-only", 0],
    ["accepted by", 1],
    ["accepted by Sam", 1],
    ["accepted by Sam:", 1],
    ["accepted by : the token is read-only", 1],
    ["accepted by <name>: the token is read-only", 1],
    ["accepted by NAME: FINDING", 1],
    ["accepted by Sam: <finding>", 1],
    ["accepted by Sam: FINDING", 1],
    ["accepted by NAME: the token is read-only", 1],
    ["accepted by  NAME: the token is read-only", 1],
    ["accepted by <human>: the token is read-only", 1],
    ["accepted by Sam: <why>", 1],
    ["accepted by Sam: the NAME constant is public", 0],
    ["accepted by Sam: ok, or <finding>", 1],
    ["accepted by `NAME`: the token is read-only", 1],
    ['accepted by "NAME": the token is read-only', 1],
    ["accepted by **NAME**: the token is read-only", 1],
    ["accepted by _NAME_: the token is read-only", 1],
    ["accepted by [NAME]: the token is read-only", 1],
    ["accepted by `<human>`: the token is read-only", 1],
    ["accepted by Sam: `FINDING`", 1],
    ["accepted by Sam: __FINDING__", 1],
    ["accepted by Sam: “<why>”.", 1],
    ["accepted by **Sam**: the `NAME` constant is public", 0],
    ["accepted by Sam: `<script>` is escaped", 0],
  ])('AC-7: on a sensitive change, "%s" exits %i', (verdict, status) => {
    const r = check(body("pass", verdict), sensitive);
    expect(r.status, r.output).toBe(status);
    expect(r.problems, r.output).toHaveLength(status);
  });

  interface Workflow {
    on: { pull_request: { types: string[] } };
    permissions?: unknown;
    jobs: Record<
      string,
      {
        if?: string;
        permissions?: unknown;
        env?: Record<string, string>;
        steps: {
          id?: string;
          if?: string;
          "continue-on-error"?: unknown;
          uses?: string;
          run?: string;
          env?: Record<string, string>;
          with?: Record<string, unknown>;
        }[];
      }
    >;
  }
  const workflow = () => {
    const path = ".github/workflows/review-verdicts.yml";
    expect(existsSync(join(repoRoot, path)), `${path} exists`).toBe(true);
    const text = read(path);
    const doc = parse(text) as Workflow;
    return { text, doc, jobs: Object.values(doc.jobs) };
  };

  it("AC-8: review-verdicts.yml runs on the five PR events, read-only, with no secret", () => {
    const { text, doc, jobs } = workflow();
    expect(Object.keys(doc.on)).toEqual(["pull_request"]);
    const events = ["edited", "opened", "ready_for_review", "reopened", "synchronize"];
    expect([...doc.on.pull_request.types].sort()).toEqual(events);
    for (const job of jobs) {
      expect(job.permissions ?? doc.permissions).toEqual({ contents: "read" });
    }
    expect(text).not.toMatch(/secrets\b|github\.token/);
  });

  it("AC-8: review-verdicts.yml passes the description only through env to --check", () => {
    const { text, jobs } = workflow();
    const steps = jobs.flatMap((job) => job.steps);
    const step = steps.find((s) => s.run?.includes("review-verdicts.mjs --check"));
    expect(step?.run?.trim()).toBe("node scripts/review-verdicts.mjs --check");
    expect(step?.env?.PR_BODY).toBe("${{ github.event.pull_request.body }}");
    expect(text.match(/pull_request\.body/g), "used once, in env").toHaveLength(1);
    const checkout = steps.find((s) => s.uses?.startsWith("actions/checkout@"));
    expect(checkout?.with).toMatchObject({ "fetch-depth": 0, "persist-credentials": false });
  });

  it("AC-8: review-verdicts.yml skips drafts, forks and Dependabot", () => {
    for (const { if: condition = "" } of workflow().jobs) {
      expect(condition).toMatch(/!\s*github\.event\.pull_request\.draft/);
      expect(condition).toMatch(/pull_request\.head\.repo\.full_name == github\.repository/);
      expect(condition).toMatch(/pull_request\.user\.login != 'dependabot\[bot\]'/);
      expect(condition, "all three must hold").not.toContain("||");
    }
  });

  /** The `ai-review` job's Review step, and the later step that reads its structured output. */
  function aiReview() {
    const text = read(".github/workflows/ai-review.yml");
    const steps = (parse(text) as Workflow).jobs["ai-review"]?.steps ?? [];
    const at = steps.findIndex((s) => s.uses?.startsWith("anthropics/claude-code-action@"));
    const review = steps[at];
    const output = `\${{ steps.${review?.id}.outputs.structured_output }}`;
    const verdict = steps.slice(at + 1).find((s) => Object.values(s.env ?? {}).includes(output));
    const name = Object.entries(verdict?.env ?? {}).find(([, value]) => value === output)?.[0];
    return { text, review, verdict, name };
  }

  it("AC-11: ai-review asks for a verdict and a later step gets it only through env", () => {
    const { text, review, verdict } = aiReview();
    const args = String(review?.with?.claude_args);
    const schemas = [...args.matchAll(/--json-schema\s+'([^']*)'/g)];
    expect(schemas, "one single-quoted --json-schema").toHaveLength(1);
    const schema = JSON.parse(schemas[0]?.[1] ?? "") as {
      properties: { verdict: { enum: string[] } };
    };
    expect(schema).toMatchObject({
      type: "object",
      required: ["verdict"],
      additionalProperties: false,
    });
    expect(Object.keys(schema.properties)).toEqual(["verdict"]);
    expect([...schema.properties.verdict.enum].sort()).toEqual(["blocked", "partial", "pass"]);
    expect(String(review?.with?.prompt)).toMatch(/structured\s+output/i);
    expect(review?.id, "the Review step has an id").toBeDefined();
    expect(verdict, "a later step with the output in env").toBeDefined();
    expect(text.match(/outputs\.structured_output/g), "used once, in env").toHaveLength(1);
    expect(verdict?.run).not.toContain("${{");
    // Neither may let a failed verdict pass or be skipped.
    expect(verdict?.if).toBeUndefined();
    expect(verdict?.["continue-on-error"]).toBeUndefined();
  });

  it.each<[string, number]>([
    ['{"verdict":"pass"}', 0],
    ['{"verdict":"blocked"}', 1],
    ['{"verdict":"partial"}', 1],
    ['{"verdict":"MARKER"}', 1],
    ["", 1],
    ["MARKER is not JSON", 1],
    ["null", 1],
  ])("AC-11: the verdict step's script, given '%s', exits %i", (value, status) => {
    const { verdict, name = "" } = aiReview();
    expect(verdict?.run, "the verdict step has a script").toBeDefined();
    const env = { ...cleanEnv(), [name]: value };
    const options = { env, encoding: "utf8" } as const;
    const r = spawnSync("bash", ["-e", "-c", verdict?.run ?? ""], options);
    const output = `${r.stdout}${r.stderr}`;
    expect(r.status, output).toBe(status);
    expect(output).toMatch(/^ai-review: [^\n]*\n$/);
    expect(output, "the raw output is not printed").not.toContain("MARKER");
  });

  it("AC-12: reviewer's In CI section says when to return blocked and partial", () => {
    const inCi = sectionText(read(".claude/agents/reviewer.md"), "In CI");
    expect(inCi).toMatch(/`blocked` (if|when)[^.;,]*\bany blocking finding/i);
    expect(inCi).toMatch(/`partial` (if|when)[^.;,]*\bincomplete/i);
  });
});
