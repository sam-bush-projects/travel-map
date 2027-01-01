import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { repoRoot } from "./repo.js";

export interface RunResult {
  status: number | null;
  /** stdout and stderr together. */
  output: string;
}

export interface RepoCopy {
  dir: string;
  run(command: string, args: string[]): RunResult;
  git(args: string[]): RunResult;
  cleanup(): void;
}

/** Identity and signing settings so commits work in any environment. */
const GIT_CONFIG = [
  "-c",
  "user.name=harness",
  "-c",
  "user.email=harness@example.invalid",
  "-c",
  "commit.gpgsign=false",
];

/**
 * Copies the repo's tracked and untracked-but-not-ignored files into a temp
 * directory, with no `.git`. Each node_modules in the copy is a real folder of
 * links to the installed one's entries, so tools run without an install.
 * Drills break files here, never in the real checkout.
 */
export function copyRepo(): RepoCopy {
  const dir = mkdtempSync(join(tmpdir(), "harness-repo-"));
  const env = cleanEnv();

  const listed = spawnSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    {
      cwd: repoRoot,
      env,
      encoding: "utf8",
    },
  );
  if (listed.status !== 0) throw new Error(`git ls-files failed: ${listed.stderr}`);
  for (const file of listed.stdout.split("\0").filter(Boolean)) {
    const from = join(repoRoot, file);
    if (!existsSync(from)) continue; // deleted in the working tree
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    cpSync(from, join(dir, file));
  }

  const packageDirs = readdirSync(join(repoRoot, "packages")).map((p) => join("packages", p));
  for (const rel of [".", ...packageDirs]) {
    const modules = join(repoRoot, rel, "node_modules");
    if (!existsSync(modules) || !existsSync(join(dir, rel))) continue;
    // A real folder of links, without pnpm's run state: pnpm refuses either of them linked.
    const copied = join(dir, rel, "node_modules");
    mkdirSync(copied);
    for (const entry of readdirSync(modules)) {
      if (entry.startsWith(".pnpm-task-run-state")) continue;
      symlinkSync(join(modules, entry), join(copied, entry));
    }
  }

  const run = (command: string, args: string[]): RunResult => {
    const result = spawnSync(command, args, { cwd: dir, env, encoding: "utf8" });
    return { status: result.status, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
  };

  return {
    dir,
    run,
    git: (args) => run("git", [...GIT_CONFIG, ...args]),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}
