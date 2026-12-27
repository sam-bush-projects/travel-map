import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { headings, parseFrontmatter } from "./markdown.js";

/** The skills from docs/specs/skills.md, plus retro (learning-loop), port-template (template-sync), grill-me and resume (usage-handoff). */
export const SKILL_NAMES = [
  "write-spec",
  "implement-spec",
  "add-package",
  "open-pr",
  "retro",
  "port-template",
  "grill-me",
  "resume",
];

/** Paths a skill may name although only projects that copy the template have them. */
const PROJECT_ONLY_PATHS = ["docs/template-sync.md"];

/** The `##` sections every SKILL.md must have. */
export const SKILL_SECTIONS = ["Read first", "Steps", "Never", "Stop and report if", "Report"];

const PATH_EXTENSIONS = /\.(md|ts|json|yml|mjs)$/;

/**
 * Repo paths named in inline backticks, outside fenced code blocks.
 * A span is a path if it contains `/` or ends in .md, .ts, .json, .yml or .mjs,
 * and has no `<`, `*` or whitespace. A `#anchor`, `:line` suffix and trailing
 * `/` are stripped.
 */
export function repoPaths(markdown: string): string[] {
  const paths: string[] = [];
  let inFence = false;
  for (const line of markdown.split("\n")) {
    if (line.trimStart().startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    for (const match of line.matchAll(/`([^`]+)`/g)) {
      const span = match[1] ?? "";
      if (/[<*\s]/.test(span)) continue;
      const path = span
        .replace(/#.*$/, "")
        .replace(/:\d+(-\d+)?$/, "")
        .replace(/\/+$/, "");
      if (!path) continue;
      if (span.includes("/") || PATH_EXTENSIONS.test(path)) paths.push(path);
    }
  }
  return paths;
}

/**
 * Checks every skill in `skillsDir`: the expected set of skills, frontmatter,
 * required sections, and that each backticked repo path exists under `root`.
 * Returns one message per problem, each starting with the skill name.
 */
export function checkSkills(skillsDir: string, root: string): string[] {
  const errors: string[] = [];
  const dirs = existsSync(skillsDir)
    ? readdirSync(skillsDir).filter((d) => statSync(join(skillsDir, d)).isDirectory())
    : [];

  for (const name of SKILL_NAMES) {
    if (!dirs.includes(name)) errors.push(`${name}: missing skill directory in ${skillsDir}`);
  }

  for (const dir of dirs.sort()) {
    if (!SKILL_NAMES.includes(dir)) {
      errors.push(`${dir}: unexpected skill (not in docs/specs/skills.md)`);
      continue;
    }
    const file = join(skillsDir, dir, "SKILL.md");
    if (!existsSync(file)) {
      errors.push(`${dir}: missing SKILL.md`);
      continue;
    }
    const { data, body } = parseFrontmatter(readFileSync(file, "utf8"));

    const name = String(data.name ?? "");
    if (name !== dir) errors.push(`${dir}: frontmatter name "${name}" should be "${dir}"`);
    const description = String(data.description ?? "");
    if (!description.includes("Use when"))
      errors.push(`${dir}: frontmatter description must say "Use when"`);

    const found = headings(body, 2);
    for (const section of SKILL_SECTIONS) {
      if (!found.includes(section)) errors.push(`${dir}: missing section "## ${section}"`);
    }

    for (const path of new Set(repoPaths(body))) {
      if (PROJECT_ONLY_PATHS.includes(path)) continue;
      if (!existsSync(join(root, path))) errors.push(`${dir}: missing file \`${path}\``);
    }
  }
  return errors;
}
