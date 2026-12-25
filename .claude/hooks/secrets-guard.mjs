// secrets-guard (PreToolUse: Read, Edit, Write, Grep, Bash).
// Denies access to `.env` and `.env.*` in any directory, except `.env.example`.
// Fails closed: any internal error denies. Not a security boundary.
import { expandBraces, parseCommands } from "./lib/shell.mjs";
import { isMain, runGuard } from "./lib/protocol.mjs";

/** @typedef {import("./lib/protocol.mjs").HookInput} HookInput */
/** @typedef {import("./lib/protocol.mjs").Verdict} Verdict */

/** Names a glob is tried against: a glob that matches one could reach a secrets file. */
const SAMPLES = [".env", ".env.local"];

/** Characters that separate path components and shell words inside a word. */
const SEPARATORS = /[\s/=:,;()<>|&'"`$]+/;

/**
 * True for `.env` and `.env.<x>`, except `.env.example`.
 * @param {string} name
 */
function isSecretName(name) {
  return name === ".env" || (name.startsWith(".env.") && name !== ".env.example");
}

/**
 * A regular expression for a shell glob, or null if it has no glob characters.
 * Like a shell without `dotglob`, a leading dot must be matched literally.
 * @param {string} glob
 * @returns {RegExp | null}
 */
function globToRegExp(glob) {
  if (!/[*?[]/.test(glob)) return null;
  if (!glob.startsWith(".")) return null; // `*`, `?` and `[...]` never match a leading dot
  let source = "";
  for (let i = 0; i < glob.length; i++) {
    const c = /** @type {string} */ (glob[i]);
    if (c === "*") source += ".*";
    else if (c === "?") source += ".";
    else if (c === "[") {
      // `[]...]` and `[!]...]` keep the first `]` inside the class.
      let j = i + 1;
      if (glob[j] === "!" || glob[j] === "^") j++;
      if (glob[j] === "]") j++;
      const close = glob.indexOf("]", j);
      if (close === -1) {
        source += "\\[";
      } else {
        let body = glob.slice(i + 1, close);
        if (body.startsWith("!")) body = `^${body.slice(1)}`;
        source += `[${body.replace(/\\/g, "\\\\")}]`;
        i = close;
      }
    } else source += c.replace(/[.+^${}()|\\\]]/g, "\\$&");
  }
  try {
    return new RegExp(`^${source}$`);
  } catch {
    return new RegExp("^\\.");
  }
}

/**
 * True when `text` names a secrets file in one of its components, or is a
 * glob that could match one.
 * @param {string} text
 */
export function touchesSecrets(text) {
  for (const word of expandBraces(text)) {
    for (const part of word.split(SEPARATORS)) {
      if (isSecretName(part)) return true;
      const re = globToRegExp(part);
      if (re && SAMPLES.some((s) => re.test(s))) return true;
    }
  }
  return false;
}

/**
 * @param {string} tool
 * @param {string} what
 */
const denial = (tool, what) =>
  `secrets-guard: denied ${tool} of ${what}: secrets files (.env, .env.*) are off limits; ` +
  "only .env.example may be used. Hooks are not a security boundary: if this is a false " +
  "positive, ask the human (see the Hooks section of AGENTS.md).";

/**
 * @param {Record<string, unknown>} toolInput
 * @param {string} key
 * @returns {string}
 */
function field(toolInput, key) {
  const value = toolInput[key];
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new Error(`tool_input.${key} is not a string`);
  return value;
}

/**
 * Decides one PreToolUse call.
 * @param {HookInput} input
 * @returns {Verdict}
 */
export function decide(input) {
  const tool = input.tool_name;
  const toolInput = input.tool_input;
  if (typeof tool !== "string") throw new Error("tool_name is missing");
  if (toolInput === null || typeof toolInput !== "object") throw new Error("tool_input is missing");

  /** @type {string[]} */
  let texts;
  switch (tool) {
    case "Read":
    case "Edit":
    case "Write":
    case "MultiEdit":
    case "NotebookEdit":
      texts = [field(toolInput, "file_path"), field(toolInput, "notebook_path")];
      break;
    case "Grep":
    case "Glob":
      texts = [field(toolInput, "path"), field(toolInput, "glob"), field(toolInput, "pattern")];
      if (tool === "Grep") texts.pop(); // a Grep pattern is a regex for file contents, not a path
      break;
    case "Bash": {
      const command = field(toolInput, "command");
      texts = parseCommands(command).flatMap((words) => words.map((w) => w.text));
      break;
    }
    default:
      return { allow: true };
  }

  const hit = texts.find((t) => t !== "" && touchesSecrets(t));
  if (hit === undefined) return { allow: true };
  return { allow: false, reason: denial(tool, JSON.stringify(hit)) };
}

if (isMain(import.meta.url)) await runGuard("secrets-guard", decide);
