// The core-lines rule and the AGENTS.md Limits reader, shared by
// `scripts/slice-size.mjs` and `packages/harness/src/specs.ts`.
// Core lines are additions plus deletions, excluding lockfiles and files under
// any `test/fixtures/` directory. Node built-ins only.

/** Lockfiles, matched by basename. */
export const LOCKFILES = ["pnpm-lock.yaml", "package-lock.json", "yarn.lock"];

/**
 * Whether a changed file counts toward core lines.
 * @param {string} path Repo-relative path, `/`-separated.
 * @returns {boolean}
 */
export function isCoreFile(path) {
  const parts = path.split("/");
  if (LOCKFILES.includes(parts.at(-1) ?? "")) return false;
  for (let i = 0; i < parts.length - 1; i++) {
    if (parts[i] === "test" && parts[i + 1] === "fixtures") return false;
  }
  return true;
}

/**
 * Sums additions plus deletions of core files in `git diff --numstat` output
 * (newline- or NUL-separated records). Binary files (`-\t-`) count 0.
 * @param {string} numstat
 * @returns {number}
 */
export function coreLines(numstat) {
  let total = 0;
  for (const record of numstat.split(/[\n\0]/)) {
    const match = /^(-|\d+)\t(-|\d+)\t(.+)$/.exec(record);
    if (!match) continue;
    const [, added = "-", deleted = "-", path = ""] = match;
    if (!isCoreFile(path)) continue;
    if (added !== "-") total += Number(added);
    if (deleted !== "-") total += Number(deleted);
  }
  return total;
}

/**
 * The spec files among `paths`: `docs/specs/*.md`, except `README.md` and `_template.md`.
 * @param {string[]} paths Repo-relative paths.
 * @returns {string[]} Sorted, without duplicates.
 */
export function specsTouched(paths) {
  const specs = paths.filter(
    (p) => /^docs\/specs\/[^/]+\.md$/.test(p) && !/\/(README|_template)\.md$/.test(p),
  );
  return [...new Set(specs)].sort();
}

/**
 * Splits a Markdown table row into trimmed cells, honouring `\|` escapes.
 * @param {string} line
 * @returns {string[]}
 */
function cells(line) {
  const inner = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return inner.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
}

/**
 * The integer `Value` of the `name` row in the AGENTS.md `## Limits` table, or NaN.
 * @param {string} agentsMd The text of AGENTS.md.
 * @param {string} name The `Limit` cell, for example `Core lines per slice`.
 * @returns {number}
 */
export function readLimit(agentsMd, name) {
  const lines = agentsMd.split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+Limits\s*$/.test(l));
  if (start === -1) return NaN;
  /** @type {string[] | undefined} */
  let header;
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,2}\s/.test(line)) break;
    if (!line.trim().startsWith("|")) {
      if (header) break;
      continue;
    }
    const row = cells(line);
    if (!header) {
      header = row;
      continue;
    }
    if (row.every((c) => /^:?-+:?$/.test(c))) continue;
    const limit = row[header.indexOf("Limit")];
    if (limit === name) return Number.parseInt(row[header.indexOf("Value")] ?? "", 10);
  }
  return NaN;
}
