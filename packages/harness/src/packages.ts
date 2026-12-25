import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/** Package directory names under `packagesDir`. */
function packageNames(packagesDir: string): string[] {
  return readdirSync(packagesDir).filter((name) => statSync(join(packagesDir, name)).isDirectory());
}

/** Source files (.ts, .mts, .js, .mjs) under a package, skipping node_modules. */
function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(full));
    else if (/\.(m?ts|m?js)$/.test(entry.name)) files.push(full);
  }
  return files;
}

/**
 * Every package with a `test` script must load the network guard through
 * `setupFiles` in its vitest.config.ts. Returns one message per offender.
 */
export function checkNetworkGuard(packagesDir: string): string[] {
  const errors: string[] = [];
  for (const name of packageNames(packagesDir)) {
    const manifestPath = join(packagesDir, name, "package.json");
    if (!existsSync(manifestPath)) continue;
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      scripts?: Record<string, string>;
    };
    if (!manifest.scripts?.test) continue;
    const configPath = join(packagesDir, name, "vitest.config.ts");
    const config = existsSync(configPath) ? readFileSync(configPath, "utf8") : "";
    if (!/setupFiles\s*:\s*\[[^\]]*network-guard/.test(config)) {
      errors.push(`${name}: vitest.config.ts does not load the network guard in setupFiles`);
    }
  }
  return errors;
}

/**
 * `cleanEnv` is defined only in test-utils. Scans each package's `src/`, where
 * shared helpers live; test files may hold definitions as fixture strings.
 * Returns one message per other definition.
 */
export function checkCleanEnvSource(packagesDir: string): string[] {
  const definition = /(function\s+cleanEnv\b|(const|let|var)\s+cleanEnv\s*=)/;
  return packageNames(packagesDir)
    .filter((name) => name !== "test-utils")
    .map((name) => join(packagesDir, name, "src"))
    .filter((src) => existsSync(src))
    .flatMap((src) => sourceFiles(src))
    .filter((file) => definition.test(readFileSync(file, "utf8")))
    .map(
      (file) =>
        `${relative(packagesDir, file)}: defines cleanEnv; import it from @ai-bootstrap/test-utils`,
    );
}

/** No package imports harness code. Returns one message per offending file. */
export function checkNoHarnessImports(packagesDir: string): string[] {
  const harnessImport = /from\s+["'](@ai-bootstrap\/harness|[./]*\/harness\/)/;
  return packageNames(packagesDir)
    .filter((name) => name !== "harness")
    .flatMap((name) => sourceFiles(join(packagesDir, name)))
    .filter((file) => harnessImport.test(readFileSync(file, "utf8")))
    .map((file) => `${relative(packagesDir, file)}: imports from packages/harness`);
}
