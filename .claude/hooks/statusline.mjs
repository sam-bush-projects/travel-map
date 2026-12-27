// statusline (the project status line, not a hook).
// Claude Code gives `rate_limits` only to the status line, so this saves the
// windows to .claude/usage.json for usage-watch and prints them.
// Always exits 0: it never fails the status line.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { readInput } from "./lib/protocol.mjs";
import { usageFile, validWindows } from "./lib/usage.mjs";

try {
  const input = /** @type {Record<string, any>} */ (await readInput());
  const windows = validWindows(input.rate_limits);
  if (windows.length > 0) {
    const saved = Object.fromEntries(
      windows.map(({ key, used_percentage, resets_at }) => [key, { used_percentage, resets_at }]),
    );
    try {
      mkdirSync(dirname(usageFile), { recursive: true });
      writeFileSync(usageFile, JSON.stringify({ at: Math.floor(Date.now() / 1000), ...saved }));
    } catch {
      // The line is still printed.
    }
  }
  const parts = windows.map((w) => `${w.short} ${Math.round(w.used_percentage)}%`);
  process.stdout.write(`${[input.model.display_name, ...parts].join(" · ")}\n`);
} catch {
  // Bad input: print nothing.
}
