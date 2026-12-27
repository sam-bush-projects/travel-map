// How a hook talks to Claude Code. No dependencies.
//
// - allow: exit 0, no output.
// - deny (PreToolUse) or feedback (PostToolUse): exit 2, the reason on stderr.
// - warning: exit 0, {"systemMessage":"hooks: warning: ..."} on stdout.
// - block a stop: exit 0, {"decision":"block","reason":...} on stdout.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * The fields of a hook input that the hooks read. Claude Code sends more.
 * @typedef {object} HookInput
 * @property {string} [session_id]
 * @property {string} [cwd]
 * @property {string} [hook_event_name]
 * @property {string} [tool_name]
 * @property {Record<string, unknown>} [tool_input]
 * @property {boolean} [stop_hook_active]
 * @property {string} [agent_type]
 * @property {string} [agent_id]
 * @property {string} [last_assistant_message]
 * @property {string} [agent_transcript_path]
 */

/**
 * A guard's verdict.
 * @typedef {object} Verdict
 * @property {boolean} allow
 * @property {string} [reason]
 */

/**
 * Reads stdin and parses it as JSON. Throws on malformed input.
 * @returns {Promise<HookInput>}
 */
export async function readInput() {
  /** @type {Buffer[]} */
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(/** @type {Buffer} */ (chunk));
  const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("hook input is not a JSON object");
  }
  return /** @type {HookInput} */ (value);
}

/**
 * Denies the tool call (or sends feedback to the agent): reason on stderr, exit 2.
 * @param {string} reason
 */
export function deny(reason) {
  process.stderr.write(`${reason}\n`);
  process.exitCode = 2;
}

/**
 * Allows, with a warning the user sees.
 * @param {string} message
 */
export function warn(message) {
  process.stdout.write(`${JSON.stringify({ systemMessage: `hooks: warning: ${message}` })}\n`);
  process.exitCode = 0;
}

/**
 * Blocks a stop: the agent goes on with `reason` as its next instruction.
 * @param {string} reason
 */
export function block(reason) {
  process.stdout.write(`${JSON.stringify({ decision: "block", reason })}\n`);
  process.exitCode = 0;
}

/**
 * True when the module with this `import.meta.url` is the script node runs,
 * not a module a test imports.
 * @param {string} url
 */
export function isMain(url) {
  const script = process.argv[1];
  if (!script) return false;
  try {
    return realpathSync(script) === realpathSync(fileURLToPath(url));
  } catch {
    return false;
  }
}

/**
 * Runs a guard: reads the input, asks `decide`, denies on any error (fails closed).
 * @param {string} name
 * @param {(input: HookInput) => Verdict} decide
 */
export async function runGuard(name, decide) {
  try {
    const input = await readInput();
    const verdict = decide(input);
    if (!verdict.allow) deny(verdict.reason ?? `${name}: denied.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    deny(
      `${name}: denied because the guard could not check this call (${message}). It fails closed. ` +
        "If this is wrong, ask the human (see the Hooks section of AGENTS.md).",
    );
  }
}
