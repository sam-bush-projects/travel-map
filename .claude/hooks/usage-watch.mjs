// usage-watch (UserPromptSubmit, PostToolUse: every tool).
// Near a usage limit, tells the model to write the handoff and end the session,
// once per session per window. A reminder, not a guard: any error is silent.
// Usage handoff threshold: 85 (AGENTS.md Limits) is the default without a row.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readLimit } from "../../scripts/core-lines.mjs";
import { readInput } from "./lib/protocol.mjs";
import { projectDir, usageFile, validWindows, warnedFile } from "./lib/usage.mjs";

const DEFAULT_THRESHOLD = 85;

/** @param {string} path */
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

/**
 * Which windows each session was warned about: `{session: {window: resets_at}}`,
 * without the windows that have reset.
 * @param {number} now Epoch seconds.
 * @returns {Record<string, Record<string, number>>}
 */
function readWarned(now) {
  try {
    const sessions = Object.entries(readJson(warnedFile)).flatMap(([id, windows]) => {
      const live = Object.entries(windows).filter(([, resetsAt]) => resetsAt > now);
      return live.length > 0 ? [[id, Object.fromEntries(live)]] : [];
    });
    return Object.fromEntries(sessions);
  } catch {
    return {};
  }
}

try {
  const { session_id, agent_id, hook_event_name } = await readInput();
  // A subagent can't hand off, and would use up the session's warning.
  if (session_id && !agent_id) {
    const now = Date.now() / 1000;
    const agentsMd = readFileSync(join(projectDir, "AGENTS.md"), "utf8");
    const limit = readLimit(agentsMd, "Usage handoff threshold");
    const threshold = Number.isNaN(limit) ? DEFAULT_THRESHOLD : limit;
    const warned = readWarned(now);
    const seen = warned[session_id] ?? {};
    const due = validWindows(readJson(usageFile)).filter(
      (w) => w.resets_at > now && w.used_percentage >= threshold && seen[w.key] !== w.resets_at,
    );
    if (due.length > 0) {
      const lines = due.map((w) => {
        const resets = new Date(w.resets_at * 1000).toISOString().slice(0, 16).replace("T", " ");
        return (
          `usage-watch: ${w.name} limit at ${Math.round(w.used_percentage)}% (resets ${resets} UTC). ` +
          "Finish the current step, update the handoff (docs/handoffs/<slug>.md, Now: line), " +
          "tell the human, and end the session. Commit and push only as AGENTS.md Boundaries allow."
        );
      });
      for (const w of due) seen[w.key] = w.resets_at;
      writeFileSync(warnedFile, JSON.stringify({ ...warned, [session_id]: seen }));
      const output = { hookEventName: hook_event_name, additionalContext: lines.join("\n") };
      process.stdout.write(`${JSON.stringify({ hookSpecificOutput: output })}\n`);
    }
  }
} catch {
  // Fails open.
}
