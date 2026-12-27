// What statusline.mjs and usage-watch.mjs share: the files and the usage windows.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const projectDir =
  process.env.CLAUDE_PROJECT_DIR || join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const usageFile = join(projectDir, ".claude", "usage.json");
export const warnedFile = join(projectDir, ".claude", "usage-warned.json");

/** The `rate_limits` windows that are watched. */
export const WINDOWS = [
  { key: "five_hour", name: "5-hour", short: "5h" },
  { key: "seven_day", name: "7-day", short: "7d" },
];

/**
 * The watched windows of `source` that have a finite percentage and reset time.
 * @param {unknown} source `rate_limits`, or the saved usage file.
 */
export function validWindows(source) {
  const data = /** @type {Record<string, any>} */ (source ?? {});
  return WINDOWS.flatMap((window) => {
    const { used_percentage, resets_at } = data[window.key] ?? {};
    return Number.isFinite(used_percentage) && Number.isFinite(resets_at)
      ? [{ ...window, used_percentage, resets_at }]
      : [];
  });
}
