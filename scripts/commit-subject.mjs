// The one rule for commit subjects and PR titles:
// `<type>[(<scope>)][!]: <summary>`.
// CLI: `node scripts/commit-subject.mjs --file <commit message file>` (the commit-msg hook)
// or `--title <PR title>`. Exit 0: pass. Exit 1: fail. Exit 2: usage or unreadable file.
// Node built-ins only, so it runs before `pnpm install`.
// Spec: docs/specs/commit-conventions.md.
import { readFileSync } from "node:fs";
import { isMain } from "../.claude/hooks/lib/protocol.mjs";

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

/** Regex source of a valid `<type>[(<scope>)][!]: ` prefix. */
export const TYPE_PREFIX = `(?:${TYPES.join("|")})(?:\\([a-z0-9-]+\\))?!?: `;

const SHAPE = /^([^\s(!:]+)(?:\(([^)]*)\))?!?: \S/;
/** Subjects git writes itself. Exempt in commit messages only. */
const GIT_SUBJECT = /^(?:Merge |Revert "|fixup! |squash! |amend! )/;
const MAX_LENGTH = { commit: 72, title: 100 };
const USAGE = "commit-subject: usage: commit-subject.mjs --file <path> | --title <text>";

/**
 * Checks a commit subject or a PR title against the rule.
 * @param {string} subject
 * @param {"commit" | "title"} kind
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function checkSubject(subject, kind) {
  if (kind === "commit" && GIT_SUBJECT.test(subject)) return { ok: true };
  const match = SHAPE.exec(subject);
  if (!match) {
    return fail(
      "the format is <type>[(<scope>)][!]: <summary>, with one space after the colon and a summary that is not empty",
    );
  }
  const [, type = "", scope] = match;
  if (!TYPES.includes(type)) return fail(`unknown type, use one of ${TYPES.join(", ")}`);
  if (scope !== undefined && !/^[a-z0-9-]+$/.test(scope)) {
    return fail("the scope is lowercase letters, digits and `-`");
  }
  const max = MAX_LENGTH[kind];
  if ([...subject].length > max) return fail(`a ${kind} is at most ${max} characters`);
  return { ok: true };
}

/**
 * @param {string} reason
 * @returns {{ ok: false, reason: string }}
 */
function fail(reason) {
  return { ok: false, reason };
}

/**
 * The first line of a commit message that is neither blank nor a `#` comment.
 * @param {string} message
 */
function subjectOf(message) {
  const line = message.split("\n").find((l) => l.trim() !== "" && !l.startsWith("#"));
  return line?.trimEnd();
}

/**
 * Runs the CLI and returns its exit code.
 * @param {string[]} argv
 * @returns {number}
 */
function main(argv) {
  const [flag, value] = argv;
  if (argv.length !== 2 || value === undefined || (flag !== "--file" && flag !== "--title")) {
    console.error(USAGE);
    return 2;
  }
  /** @type {string | undefined} */
  let subject = value;
  if (flag === "--file") {
    try {
      subject = subjectOf(readFileSync(value, "utf8"));
    } catch {
      console.error(`${USAGE} (cannot read ${JSON.stringify(value)})`);
      return 2;
    }
  }
  const result =
    subject === undefined
      ? fail("the message has no subject line")
      : checkSubject(subject, flag === "--file" ? "commit" : "title");
  if (result.ok) return 0;
  const shown = (subject ?? "").replace(/[\r\n]+/g, " ");
  console.error(`commit-subject: ${result.reason}: "${shown}"`);
  return 1;
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
