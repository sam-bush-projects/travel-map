import { describe, expect, it } from "vitest";
import {
  caseTitle,
  decision,
  loadFixtures,
  loadSecretsGuard,
  preToolUse,
  runHook,
  type HookCase,
} from "./hooks-helpers.js";

const fixtures = loadFixtures("secrets");

/** `Tool subject` keys for a list of cases, matching caseTitle without the suffixes. */
const keys = (cases: HookCase[]) =>
  cases.map((c) =>
    c.tool_name === "Grep"
      ? `Grep ${JSON.stringify({ path: c.tool_input.path, glob: c.tool_input.glob })}`
      : `${c.tool_name} ${String(c.tool_input.command ?? c.tool_input.file_path)}`,
  );

/** Every case the spec lists under AC-5. */
const SPEC_DENY = [
  ...["Read", "Edit", "Write"].flatMap((tool) =>
    [".env", ".env.local", "apps/x/.env"].map((p) => `${tool} ${p}`),
  ),
  `Grep ${JSON.stringify({ path: ".env" })}`,
  `Grep ${JSON.stringify({ glob: ".env*" })}`,
  ...[
    "cat .env",
    'cat ".env"',
    "cat '.env.local'",
    "cat .env{,.local}",
    "cat {a,.env}",
    "cat .e*",
    "cat .*",
    "source .env",
    "find . -name '.env*'",
  ].map((c) => `Bash ${c}`),
];

/** Every case the spec lists under AC-6, except the heredoc (checked separately). */
const SPEC_ALLOW = [
  "Read .env.example",
  ...[
    "node -e 'console.log(process.env.HOME)'",
    "jq '.field[]' x.json",
    "gh pr view 1 --template '{{.title}}'",
    "ls -a",
    "git add docs/x.md",
    "cat README.md",
  ].map((c) => `Bash ${c}`),
];

describe("hooks", () => {
  it("AC-5: secrets.json has every deny case the spec lists, and at least one known false positive", () => {
    expect(keys(fixtures.deny)).toEqual(expect.arrayContaining(SPEC_DENY));
    expect(fixtures.deny.some((c) => c.knownFalsePositive)).toBe(true);
  });

  it.each(fixtures.deny.map((c) => [caseTitle(c), c] as const))(
    "AC-5: denies %s with a reason mentioning secrets",
    async (_title, c) => {
      const { decide } = await loadSecretsGuard();
      const result = decide(preToolUse(c));
      expect(result.allow).toBe(false);
      expect(result.reason).toMatch(/secret/i);
    },
  );

  it("AC-6: secrets.json has every allow case the spec lists, including a heredoc that mentions .env", () => {
    expect(keys(fixtures.allow)).toEqual(expect.arrayContaining(SPEC_ALLOW));
    expect(
      fixtures.allow.some(
        (c) =>
          c.tool_name === "Bash" &&
          String(c.tool_input.command).includes("<<") &&
          String(c.tool_input.command).includes(".env"),
      ),
    ).toBe(true);
  });

  it.each(fixtures.allow.map((c) => [caseTitle(c), c] as const))(
    "AC-6: allows %s",
    async (_title, c) => {
      const { decide } = await loadSecretsGuard();
      expect(decide(preToolUse(c))).toMatchObject({ allow: true });
    },
  );

  it("AC-7: secrets-guard denies malformed (non-JSON) input, via run.sh with stdin `not json`", () => {
    const result = decision(runHook("secrets-guard", "not json"));
    expect(result.denied, result.output).toBe(true);
    expect(result.reason).not.toBe("");
  });
});
