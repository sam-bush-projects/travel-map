// Finds the spec a pull request implements: `node scripts/pr-spec-path.mjs`.
// Reads the PR body from PR_BODY (untrusted text: never interpolate it into a
// shell command), finds the one `Spec: <path>` line, validates it and prints
// the path. Node built-ins only, so it runs before `pnpm install`.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const SPEC_PATTERN = /^docs\/specs\/[a-z0-9]+(-[a-z0-9]+)*\.md$/;

/**
 * Returns the spec path named by the body, or an error message.
 * @param {string} body The PR body.
 * @returns {{ path: string } | { error: string }}
 */
function specPath(body) {
  const paths = body
    .split(/\r?\n/)
    .map((line) => /^Spec: (.*)$/.exec(line)?.[1])
    .filter((path) => path !== undefined);
  if (paths.length === 0) return { error: "no `Spec: docs/specs/<slug>.md` line in the PR body" };
  if (paths.length > 1) return { error: `more than one Spec: line (${paths.length})` };
  const path = paths[0] ?? "";
  if (!SPEC_PATTERN.test(path)) {
    return { error: `${JSON.stringify(path)} does not match the pattern ${SPEC_PATTERN.source}` };
  }
  if (!existsSync(join(root, path))) return { error: `${path} is missing` };
  return { path };
}

const result = specPath(process.env.PR_BODY ?? "");
if ("error" in result) {
  console.error(`pr-spec-path: ${result.error}`);
  process.exit(1);
}
console.log(result.path);
