// The one check command: `pnpm check`.
// Runs the steps cheapest first and stops at the first failure.
// Each step prints a `check: <step>` line so its output is easy to find.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const REQUIRED_SCRIPTS = ["typecheck", "test"];

/** Every workspace package must define the per-package steps, or it would be skipped silently. */
function checkPackages() {
  const problems = [];
  const packagesDir = join(root, "packages");
  for (const name of existsSync(packagesDir) ? readdirSync(packagesDir) : []) {
    const manifest = join("packages", name, "package.json");
    if (!existsSync(join(root, manifest))) continue;
    const scripts = JSON.parse(readFileSync(join(root, manifest), "utf8")).scripts ?? {};
    for (const script of REQUIRED_SCRIPTS) {
      if (!scripts[script]) problems.push(`${manifest}: missing "${script}" script`);
    }
  }
  for (const problem of problems) console.error(problem);
  return problems.length === 0 ? 0 : 1;
}

// `pnpm -s check` exports npm_config_reporter=silent, which makes the nested
// `pnpm -r run` hide the tools' error output. Each step always shows its errors.
const stepEnv = { ...process.env };
delete stepEnv.npm_config_reporter;
delete stepEnv.npm_config_loglevel;

// `--stream` starts each line of a `-r` step with its package.
const pnpm =
  (...args) =>
  () =>
    spawnSync("pnpm", args, { cwd: root, env: stepEnv, stdio: "inherit" }).status ?? 1;

const steps = [
  ["packages", checkPackages],
  ["format", pnpm("run", "--silent", "format:check")],
  ["lint", pnpm("run", "--silent", "lint")],
  ["typecheck", pnpm("-r", "--stream", "run", "typecheck")],
  ["test", pnpm("-r", "--stream", "run", "test")],
];

const timings = [];
for (const [name, step] of steps) {
  console.log(`\ncheck: ${name}`);
  const started = performance.now();
  const status = step();
  timings.push(`${name} ${((performance.now() - started) / 1000).toFixed(1)}s`);
  if (status !== 0) {
    console.error(`\ncheck: FAILED at ${name} (${timings.join(", ")})`);
    process.exit(status);
  }
}
console.log(`\ncheck: passed (${timings.join(", ")})`);
