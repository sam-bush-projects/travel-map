import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { sectionText } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

/** The checker under test. Loaded per test, so each test fails on its own. */
const load = () => import("../src/agent-setup.js");

const REPO = "sam-bush-projects/ai-bootstrap";
const RAW = `https://raw.githubusercontent.com/${REPO}/main/`;
const URL = `${RAW}bootstrap.md`;
const fetchLine = (url: string) =>
  `> Fetch and follow the instructions at ${url} to bootstrap my AI repo.`;
const OTHER = fetchLine(`${RAW}x.md`);
const SECTIONS = ["Before you start", "Pick a path", "Never", "Report"];
const NEVER_ITEMS = [
  ["merging", "- Never merge, approve or enable auto-merge."],
  ["force-push", "- Never force-push, or push to the default branch."],
  ["secrets", "- Never read or print secrets."],
  ["repository settings", "- Never change repository settings; they are human steps."],
  ["pushing unasked", "- Never commit, push or open a PR unless the human asks."],
] as const;

/** A file's text in the real checkout, or "" when it does not exist. */
const repoFile = (path: string) =>
  existsSync(join(repoRoot, path)) ? readFileSync(join(repoRoot, path), "utf8") : "";

type Opts = Partial<Record<"h1" | "prompt" | "pathB" | "extra", string>> & {
  order?: string[];
  never?: string[];
};

/** A valid bootstrap.md, built from parts so each test can break one. */
function bootstrapText(o: Opts = {}): string {
  const body: Record<string, string> = {
    "Before you start": "Ask the human about the repo, stack and agent, then wait for the answers.",
    "Pick a path": [
      `### A. New project\n\nRun \`gh repo create <owner>/<name> --template ${REPO} --clone\`,`,
      `then follow [README.md](${RAW}README.md) path A. See https://docs.github.com/en/repositories.\n`,
      o.pathB ?? `### B. Other\n\nFollow [it](${RAW}docs/harness-bootstrap-prompt.md).`,
      ...(o.extra ? ["", o.extra] : []),
    ].join("\n"),
    Never: (o.never ?? NEVER_ITEMS.map(([, line]) => line)).join("\n"),
    Report: "Say which path, what was created, the check result and the human steps left.",
  };
  return [
    o.h1 ?? "# Bootstrap an AI-led repo",
    o.prompt ?? fetchLine(URL),
    ...(o.order ?? SECTIONS).map((h) => `## ${h}\n\n${body[h] ?? ""}`),
  ].join("\n\n");
}

/** A minimal README "Use it for a new project" section, with optional overrides. */
const readmeText = (o: { prompt?: string; step2?: string } = {}) =>
  [
    `# ai-bootstrap\n\n## Use it for a new project\n\n${o.prompt ?? fetchLine(URL)}\n\n### A. Copy it\n`,
    "1. Create the repo from this one.",
    o.step2 ?? "2. Replace the names, and delete `bootstrap.md`: its URL points to the template.",
    "3. Install and check.\n\n## Keep it improving\n",
  ].join("\n");

/** The errors name `want` (a substring, or a pattern); so there is at least one. */
function expectNamed(errors: string[], want: string | RegExp): void {
  const all = errors.join("\n");
  expect(
    typeof want === "string" ? all.includes(want) : want.test(all),
    `${all} names ${want}`,
  ).toBe(true);
}

const BAD_LINKS = [
  ["a relative link", "docs/setup.md"],
  ["another owner", "https://raw.githubusercontent.com/sbush92/ai-bootstrap/main/README.md"],
  ["another branch", `https://raw.githubusercontent.com/${REPO}/master/README.md`],
  ["a missing path", `${RAW}docs/does-not-exist.md`],
  ["a non-raw link into this repo", `https://github.com/${REPO}/blob/main/README.md`],
] as const;

const BAD_BOOTSTRAPS: [string, Opts, string | RegExp][] = [
  ...SECTIONS.map((s): [string, Opts, string] => [
    `a missing "${s}" section fails naming it`,
    { order: SECTIONS.filter((h) => h !== s) },
    s,
  ]),
  [
    "H2 sections out of order fail naming a section",
    { order: ["Before you start", "Never", "Pick a path", "Report"] },
    /Pick a path|Never/,
  ],
  ["two H1 headings fail", { h1: "# Bootstrap\n\n# Another title" }, /H1/],
  ["no H1 heading fails", { h1: "Bootstrap" }, /H1/],
  ["a missing one-line prompt fails naming the prompt", { prompt: "Read on." }, /prompt/i],
  ["a prompt with another URL fails naming the prompt", { prompt: OTHER }, /prompt/i],
  ["a Pick a path section without path B fails naming path B", { pathB: "" }, /path B/i],
  ...NEVER_ITEMS.map(([name]): [string, Opts, RegExp] => [
    `a Never section without "${name}" fails naming it`,
    { never: NEVER_ITEMS.filter(([n]) => n !== name).map(([, line]) => line) },
    new RegExp(name, "i"),
  ]),
];

const BAD_READMES: [string, { prompt?: string; step2?: string }, string | RegExp][] = [
  ["a README without the prompt fails naming the prompt", { prompt: "Copy it." }, /prompt/i],
  ["a README prompt with another URL fails naming the prompt", { prompt: OTHER }, /prompt/i],
  [
    "a README step 2 not deleting bootstrap.md fails naming it",
    { step2: "2. Go." },
    "bootstrap.md",
  ],
];

describe("agent-setup", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** Errors for a bootstrap text, in a temp root holding the files the valid text links to. */
  async function bootErrors(text: string): Promise<string[]> {
    const root = mkdtempSync(join(tmpdir(), "agent-setup-"));
    dirs.push(root);
    mkdirSync(join(root, "docs"));
    for (const f of ["README.md", "bootstrap.md", "docs/harness-bootstrap-prompt.md"])
      writeFileSync(join(root, f), "# file\n");
    return (await load()).checkBootstrap(text, root);
  }

  it("AC-1: the public URL is the raw main-branch URL of bootstrap.md", async () => {
    const { BOOTSTRAP_URL, RAW_PREFIX } = await load();
    expect(RAW_PREFIX).toBe(RAW);
    expect(BOOTSTRAP_URL).toBe(URL);
  });

  it("AC-1: the real bootstrap.md has one H1, the prompt, the four H2 sections in order, both paths and every Never item", async () => {
    const text = repoFile("bootstrap.md");
    expect(text, "bootstrap.md exists at the repo root").not.toBe("");
    expect(text).toContain(`Fetch and follow the instructions at ${URL}`);
    expect((await load()).checkBootstrap(text, repoRoot)).toEqual([]);
  });

  it("AC-1: a valid bootstrap text passes", async () => {
    expect(await bootErrors(bootstrapText())).toEqual([]);
  });

  it.each(BAD_BOOTSTRAPS)("AC-1: %s", async (_why, opts, want) => {
    expectNamed(await bootErrors(bootstrapText(opts)), want);
  });

  it("AC-2: every in-repo link in the real bootstrap.md is a raw main URL to a file that exists", async () => {
    const text = repoFile("bootstrap.md");
    expect(text, "bootstrap.md exists at the repo root").not.toBe("");
    const links = text.match(/https:\/\/raw\.githubusercontent\.com\/[^\s)>`'"]+/g) ?? [];
    expect(links.length, "bootstrap.md links into the repo").toBeGreaterThan(0);
    expect((await load()).checkBootstrap(text, repoRoot)).toEqual([]);
  });

  it("AC-2: external links and backticked commands are not checked as repo links", async () => {
    // The valid text has a docs.github.com URL and a `gh repo create … --template` command.
    expect(await bootErrors(bootstrapText())).toEqual([]);
  });

  it.each(BAD_LINKS)("AC-2: %s fails naming the link", async (_why, link) => {
    expectNamed(await bootErrors(bootstrapText({ extra: `See [this file](${link}).` })), link);
  });

  it("AC-2: a bare raw URL on a missing path fails naming the link", async () => {
    const link = `${RAW}docs/gone.md`;
    expectNamed(await bootErrors(bootstrapText({ extra: `Then read ${link} too.` })), link);
  });

  it('AC-3: README "Use it for a new project" shows the prompt with the same URL as bootstrap.md', async () => {
    const readme = repoFile("README.md");
    const section = sectionText(readme, "Use it for a new project");
    expect(section).toContain(`Fetch and follow the instructions at ${URL}`);
    const urlIn = (text: string) =>
      /Fetch and follow the instructions at (\S+)/.exec(text)?.[1] ?? "";
    expect(urlIn(repoFile("bootstrap.md")), "bootstrap.md prompt URL").toBe(URL);
    expect(urlIn(section), "README prompt URL").toBe(urlIn(repoFile("bootstrap.md")));
    expect((await load()).checkReadmePrompt(readme)).toEqual([]);
  });

  it("AC-3: README path A step 2 tells a copied project to delete bootstrap.md", () => {
    const section = sectionText(repoFile("README.md"), "Use it for a new project");
    const step2 = /^2\. [\s\S]*?(?=^3\. )/m.exec(section)?.[0] ?? "";
    expect(step2, "path A step 2").toContain("bootstrap.md");
    expect(step2.toLowerCase()).toContain("delete");
  });

  it("AC-3: a valid README section passes", async () => {
    expect((await load()).checkReadmePrompt(readmeText())).toEqual([]);
  });

  it.each(BAD_READMES)("AC-3: %s", async (_why, opts, want) => {
    expectNamed((await load()).checkReadmePrompt(readmeText(opts)), want);
  });
});
