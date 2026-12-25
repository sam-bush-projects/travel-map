// review-record (SubagentStop: reviewer).
// When the reviewer's report passes (no blocking findings, status complete),
// records the working tree's hash in .claude/reviews/<tree>.json so that
// review-gate lets a push of exactly that content through. Otherwise warns.
// Always exits 0. Not a security boundary.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isMain, readInput, warn } from "./lib/protocol.mjs";

/** @typedef {import("./lib/protocol.mjs").HookInput} HookInput */

/**
 * Runs git with no inherited GIT_* variables.
 * @param {string} cwd
 * @param {string[]} args
 * @param {Record<string, string>} [extraEnv]
 */
function git(cwd, args, extraEnv = {}) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")),
  );
  const r = spawnSync("git", args, { cwd, env: { ...env, ...extraEnv }, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args[0]}: ${(r.stderr ?? "").trim()}`);
  return r.stdout.trim();
}

/**
 * The text under a `### <name>` heading, up to the next heading.
 * @param {string} text
 * @param {string} name
 */
function section(text, name) {
  const match = new RegExp(
    `^###\\s+${name}\\s*$([\\s\\S]*?)(?=^#{1,6}\\s|(?![\\s\\S]))`,
    "mi",
  ).exec(text);
  return match ? (match[1] ?? "").trim() : undefined;
}

/**
 * Reads a reviewer report.
 * @param {string | undefined} text
 * @returns {{ pass: true } | { pass: false, reason: string }}
 */
export function parseReport(text) {
  const status = text === undefined ? undefined : section(text, "Status");
  if (text === undefined || status === undefined) return { pass: false, reason: "no report found" };
  if (!/^complete\b/i.test(status) || /partial/i.test(status)) {
    return { pass: false, reason: "status partial" };
  }
  const blocking = section(text, "Blocking") ?? "";
  const findings = blocking
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^(?:[-*]|\d+\.)(?:\s|$)/.test(l))
    .map((l) => l.replace(/^(?:[-*]|\d+\.)\s*/, ""))
    .filter((l) => !/^none\.?$/i.test(l));
  if (findings.length > 0) return { pass: false, reason: "blocking findings" };
  return { pass: true };
}

/**
 * The `message` of the last SubagentHandback tool call in a JSONL transcript.
 * @param {string | undefined} path
 * @returns {string | undefined}
 */
function handbackReport(path) {
  if (!path) return undefined;
  let lines;
  try {
    lines = readFileSync(path, "utf8").split("\n");
  } catch {
    return undefined;
  }
  /** @type {string | undefined} */
  let found;
  for (const line of lines) {
    try {
      const content = JSON.parse(line)?.message?.content;
      if (!Array.isArray(content)) continue;
      for (const block of content) {
        if (block?.type === "tool_use" && block.name === "SubagentHandback") {
          if (typeof block.input?.message === "string") found = block.input.message;
        }
      }
    } catch {
      // A damaged line is skipped.
    }
  }
  return found;
}

/**
 * The hash of the working tree (tracked, modified and untracked, not ignored),
 * built in a temporary index so the real one is untouched.
 * @param {string} cwd
 */
export function snapshotTree(cwd) {
  const top = git(cwd, ["rev-parse", "--show-toplevel"]);
  const dir = mkdtempSync(join(tmpdir(), "review-index-"));
  try {
    const env = { GIT_INDEX_FILE: join(dir, "index") };
    git(top, ["read-tree", "HEAD"], env);
    git(top, ["add", "-A"], env);
    return { top, tree: git(top, ["write-tree"], env), head: git(top, ["rev-parse", "HEAD"]) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** @param {HookInput} input */
function record(input) {
  if (input.agent_type !== "reviewer") return warn("review-record: not recorded: not the reviewer");
  const message = input.last_assistant_message;
  const text =
    message !== undefined && section(message, "Status") !== undefined
      ? message
      : (handbackReport(input.agent_transcript_path) ?? message);
  const report = parseReport(text);
  if (!report.pass) return warn(`review-record: not recorded: ${report.reason}`);
  const { top, tree, head } = snapshotTree(input.cwd ?? process.cwd());
  const reviews = join(top, ".claude", "reviews");
  mkdirSync(reviews, { recursive: true });
  const data = {
    tree,
    head,
    agent_id: input.agent_id ?? null,
    recorded_at: new Date().toISOString(),
  };
  writeFileSync(join(reviews, `${tree}.json`), `${JSON.stringify(data, null, 2)}\n`);
}

if (isMain(import.meta.url)) {
  try {
    record(await readInput());
  } catch (error) {
    warn(`review-record: not recorded: ${error instanceof Error ? error.message : String(error)}`);
  }
}
