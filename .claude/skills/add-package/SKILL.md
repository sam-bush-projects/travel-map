---
name: add-package
description: Adds a workspace package under packages/ that passes pnpm check from its first commit. Use when a change needs a new workspace package.
---

# add-package

A new package must have its scripts, network guard and docs in place before its first test, or `pnpm check` fails. This skill sets all of that up in one go.

## Read first

- `AGENTS.md` (in context): Commands (`pnpm install`), Dependency rules and Conventions (scripts, pinned toolchain).
- `docs/testing.md`: tiers and "Adding a package's tests".
- `packages/test-utils/`: the smallest existing package. Copy its shape: `packages/test-utils/package.json`, `packages/test-utils/tsconfig.json`, `packages/test-utils/vitest.config.ts`, `packages/test-utils/AGENTS.md`.
- `tsconfig.base.json`, which every package's tsconfig extends.
- The approved spec that asks for the package.

## Steps

1. Pick a kebab-case name. The directory is `packages/<name>/`; the package name is the workspace scope plus the name, for example @ai-bootstrap/<name>.
2. Create `packages/<name>/package.json`:

   ```json
   {
     "name": "@ai-bootstrap/<name>",
     "version": "0.0.0",
     "private": true,
     "type": "module",
     "scripts": {
       "typecheck": "tsc --noEmit",
       "test": "vitest run"
     },
     "devDependencies": {
       "@ai-bootstrap/test-utils": "workspace:*"
     }
   }
   ```

   Add a `test:e2e` script only if the package has e2e tests.

3. Create its tsconfig, extending the base:

   ```json
   {
     "extends": "../../tsconfig.base.json",
     "include": ["src", "test", "*.ts"]
   }
   ```

4. Create its Vitest config. It must load the network guard:

   ```ts
   import { defineConfig } from "vitest/config";

   export default defineConfig({
     test: {
       include: ["test/**/*.test.ts"],
       exclude: ["test/**/*.e2e.test.ts", "test/**/*.int.test.ts"],
       setupFiles: ["@ai-bootstrap/test-utils/network-guard"],
     },
   });
   ```

5. Add source under `packages/<name>/src/` and at least one test under `packages/<name>/test/` (from the spec's `AC-n:` tests, written by `test-writer`).
6. Write `packages/<name>/AGENTS.md` with: a one-line purpose, Commands, Map, Specs (spec → test files) and Gotchas. Follow `packages/harness/AGENTS.md`.
7. Add any third-party dependency at an exact version (`saveExact` in `pnpm-workspace.yaml`):

   ```sh
   pnpm --filter @ai-bootstrap/<name> add -D <dep>
   ```

8. Install, so the workspace link and the lockfile are in place:

   ```sh
   pnpm install
   ```

9. Add the package to the Architecture map in `AGENTS.md`, and to the Dependency rules if it adds one. If it handles sign-in, API routes, outbound fetches or deploys under a path that `.github/security-paths.txt` does not match, add a line there.
10. Run `pnpm format`, then `pnpm check`, then `pnpm test:e2e`: the drills run every package in a copy of the repo whose `node_modules` is a folder of links, where a new package can fail although `pnpm check` passes. Commit `pnpm-lock.yaml` with the package: CI installs with a frozen lockfile.

## Never

- Never add a package without `typecheck` and `test` scripts.
- Never write a Vitest config without the network guard in `setupFiles`, and never work around the guard.
- Never import `packages/harness` from a package. Product packages never import harness code.
- Never make `packages/test-utils` import a workspace package.
- Never add a dependency with a range (`^`, `~`), and never edit `pnpm-lock.yaml` by hand.
- Never add a package that no approved spec asks for.

## Stop and report if

- `pnpm install` fails, or needs network access the sandbox does not allow. Give the human the exact command to run.
- `pnpm check` fails on the new package's config, and the cause is not clear from the message.
- The package would need a dependency rule that `AGENTS.md` forbids.

## Report

- The package path and name.
- Files created, one line each.
- Dependencies added, with exact versions.
- The last line of `pnpm check`.
