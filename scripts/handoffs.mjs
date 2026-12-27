// Lists the open handoffs and the next action of each: `pnpm handoffs` (spec:
// docs/specs/usage-handoff.md). A handoff is `docs/handoffs/*.md` (not `_template.md`) in the
// working tree; it is open unless its spec is `implemented` or `superseded`. Prints one
// `open:` line per open handoff, sorted by file name, or `handoffs: nothing to pick up`.
// Read-only. Exits 0; 1 on a git error (one `handoffs:` line on stderr). Node built-ins only.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The repo root, so the script also works from a subfolder. */
function repoRoot() {
  const r = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" });
  if (r.error || r.status !== 0) {
    const reason = r.error?.message ?? (r.stderr.trim().split("\n")[0] || `git exit ${r.status}`);
    process.stderr.write(`handoffs: ${reason}\n`);
    process.exit(1);
  }
  return r.stdout.trim();
}

/**
 * A frontmatter value without its trailing `# comment`, or "".
 * @param {string} text
 * @param {string} key
 */
function frontmatter(text, key) {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  const value = new RegExp(`^${key}:(.*)$`, "m").exec(block)?.[1] ?? "";
  return value.replace(/\s#.*$/, "").trim();
}

/**
 * The lines under `## <heading>`, up to the next `##` heading, as `checkHandoffs()` reads it.
 * @param {string} text
 * @param {string} heading
 */
function section(text, heading) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.trimEnd() === `## ${heading}`);
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^## /.test(l));
  return end < 0 ? rest : rest.slice(0, end);
}

/**
 * The first slice that is not merged, with its state.
 * @param {string} text
 */
function nextSlice(text) {
  const [header = [], , ...rows] = section(text, "Slices")
    .filter((l) => l.startsWith("|"))
    .map((l) => l.split("|").map((cell) => cell.trim()));
  if (rows.length === 0) return "no slices";
  const row = rows.find((r) => r[header.indexOf("State")] !== "merged");
  if (!row) return "all slices merged";
  return `slice ${row[header.indexOf("#")]} ${row[header.indexOf("State")]}`;
}

const root = repoRoot();
const dir = join(root, "docs/handoffs");
const files = existsSync(dir)
  ? readdirSync(dir).filter((f) => f.endsWith(".md") && f !== "_template.md")
  : [];
const open = [];
for (const file of files.sort()) {
  const text = readFileSync(join(dir, file), "utf8");
  const spec = frontmatter(text, "spec");
  const specPath = join(root, spec);
  const hasSpec = spec !== "none" && spec !== "";
  if (hasSpec && existsSync(specPath)) {
    const status = frontmatter(readFileSync(specPath, "utf8"), "status");
    if (status === "implemented" || status === "superseded") continue;
  }
  const slice = hasSpec ? nextSlice(text) : "no slices";
  const now = /^Now:[ \t]*(\S.*)$/m.exec(section(text, "Next session").join("\n"))?.[1] ?? "none";
  open.push(`open: docs/handoffs/${file} · ${slice} · Now: ${now.trim()}`);
}
console.log(open.length > 0 ? open.join("\n") : "handoffs: nothing to pick up");
