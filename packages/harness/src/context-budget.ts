import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { readLimit } from "../../../scripts/core-lines.mjs";
import { parseFrontmatter } from "./markdown.js";

/** A line that tells the model to read root `AGENTS.md` as a file. */
const READS_AGENTS_MD = /\bread\s+`?AGENTS\.md\b/i;

/** Skill and agent files under `root`, as repo-relative paths. */
function promptFiles(root: string): string[] {
  const files: string[] = [];
  const skills = join(root, ".claude/skills");
  if (existsSync(skills)) {
    for (const name of readdirSync(skills).sort()) {
      if (existsSync(join(skills, name, "SKILL.md"))) files.push(`.claude/skills/${name}/SKILL.md`);
    }
  }
  const agents = join(root, ".claude/agents");
  if (existsSync(agents)) {
    for (const name of readdirSync(agents).sort()) {
      if (name.endsWith(".md")) files.push(`.claude/agents/${name}`);
    }
  }
  return files;
}

/**
 * Files git tracks under `root`, as repo-relative paths. With no `.git` (the
 * e2e drills run `pnpm check` in such a copy), every file but `node_modules`.
 */
function trackedFiles(root: string): string[] {
  if (!existsSync(join(root, ".git"))) {
    const walk = (dir: string): string[] =>
      readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
        if (entry.name === "node_modules") return [];
        const path = dir === "" ? entry.name : `${dir}/${entry.name}`;
        return entry.isDirectory() ? walk(path) : [path];
      });
    return walk("");
  }
  const listed = spawnSync("git", ["ls-files", "-z"], {
    cwd: root,
    env: cleanEnv(),
    encoding: "utf8",
  });
  if (listed.status !== 0) throw new Error(`git ls-files failed: ${listed.stderr}`);
  return listed.stdout.split("\0").filter(Boolean);
}

/** The `paths:` globs of a rule file, or undefined unless it is a non-empty list of strings. */
function ruleGlobs(text: string): string[] | undefined {
  let paths: unknown;
  try {
    paths = parseFrontmatter(text).data["paths"];
  } catch {
    return undefined; // invalid YAML
  }
  if (!Array.isArray(paths) || paths.length === 0) return undefined;
  return paths.every((p): p is string => typeof p === "string") ? paths : undefined;
}

/** Problems with `.claude/rules/*.md`: their `paths:` globs, and their pointer in `AGENTS.md`. */
function ruleProblems(root: string, agentsMd: string): string[] {
  const dir = join(root, ".claude/rules");
  const names = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith(".md")) : [];
  if (names.length === 0) return [];
  const errors: string[] = [];
  const tracked = trackedFiles(root);
  for (const name of names.sort()) {
    const path = `.claude/rules/${name}`;
    const globs = ruleGlobs(readFileSync(join(dir, name), "utf8"));
    if (!globs) {
      errors.push(`context-budget: ${path}: \`paths:\` must be a non-empty list of globs`);
    }
    for (const glob of globs ?? []) {
      if (!tracked.some((file) => matchesGlob(file, glob))) {
        errors.push(`context-budget: ${path}: \`paths:\` glob "${glob}" matches no tracked file`);
      }
    }
    if (!agentsMd.includes(path)) {
      errors.push(`context-budget: ${path}: AGENTS.md never names it; add a pointer`);
    }
  }
  return errors;
}

// AGENTS.md size: 18000 (AGENTS.md Limits; the checker reads it from there).
/**
 * Checks what every session loads (spec: docs/specs/context-budget.md): root
 * `AGENTS.md` stays within its `AGENTS.md size` Limits row (bytes), no skill
 * or agent tells the model to read `AGENTS.md`, which is already in context,
 * and every `.claude/rules/*.md` is path-scoped (`paths:` globs that match
 * tracked files, so it doesn't load in every session) and named in
 * `AGENTS.md`. Returns one message per problem; empty means within budget.
 */
export function checkContextBudget(root: string): string[] {
  const errors: string[] = [];
  const agentsMd = readFileSync(join(root, "AGENTS.md"), "utf8");
  const cap = readLimit(agentsMd, "AGENTS.md size");
  const size = Buffer.byteLength(agentsMd, "utf8");
  if (Number.isNaN(cap)) {
    errors.push('context-budget: AGENTS.md Limits has no "AGENTS.md size" row');
  } else if (size > cap) {
    errors.push(`context-budget: AGENTS.md is ${size} bytes, cap ${cap} (AGENTS.md Limits)`);
  }

  for (const path of promptFiles(root)) {
    const lines = readFileSync(join(root, path), "utf8").split(/\r?\n/);
    lines.forEach((line, i) => {
      if (READS_AGENTS_MD.test(line) && !line.includes("(in context)")) {
        errors.push(
          `context-budget: ${path}:${i + 1}: tells the model to read AGENTS.md, which is already in context; write \`AGENTS.md\` (in context): <sections>`,
        );
      }
    });
  }
  errors.push(...ruleProblems(root, agentsMd));
  return errors;
}
