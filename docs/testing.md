# Testing

**Pick the lowest tier that proves the criterion.** A unit test that proves an acceptance criterion beats an e2e test that proves the same thing: it is faster, runs on every commit and fails closer to the cause.

## Tiers

| Tier                   | Files                                        | Command         | Runs in        | Network                          |
| ---------------------- | -------------------------------------------- | --------------- | -------------- | -------------------------------- |
| unit                   | `test/**/*.test.ts`                          | `pnpm check`    | pre-commit, CI | local hosts only (network guard) |
| fixture                | `test/**/*.test.ts` reading `test/fixtures/` | `pnpm check`    | pre-commit, CI | local hosts only (network guard) |
| integration (optional) | `test/**/*.int.test.ts`                      | `pnpm test:int` | CI             | local services only (Docker)     |
| e2e                    | `test/**/*.e2e.test.ts`                      | `pnpm test:e2e` | CI             | local hosts only (network guard) |

Built in this template: **unit** and **e2e**. The **fixture** and **integration** tiers are conventions for projects that need them (see below).

## Picking a tier

1. Pure logic, parsing, config shape → **unit**.
2. Code that processes external inputs (pages, files, API responses) → **fixture**: save a real input under `test/fixtures/` and test against it. Never fetch it live.
3. Code that needs a real database or queue → **integration**, against a local service in Docker.
4. A whole command or flow, run the way a user runs it → **e2e**. The harness drills (`packages/harness/test/check.e2e.test.ts`) are examples.

## Network guard

- Every unit, fixture and e2e Vitest config loads `@ai-bootstrap/test-utils/network-guard` through `setupFiles`.
- A connection to any host other than `localhost`, `127.0.0.0/8` or `::1` throws `network guard: blocked connection to <host>:<port>`, and the test fails.
- It wraps `net.Socket.prototype.connect`, so `fetch`, `http`, `https`, `tls` and `net` are all covered, before any DNS lookup.
- There is no per-test opt-out. A test that needs a real service belongs in the integration tier, whose config does not load the guard.
- `packages/harness/test/test-config.test.ts` fails if a package's `vitest.config.ts` does not load the guard.
- The guard only covers code running inside the Vitest process. Child processes a test spawns are not guarded. It prevents accidents; it is not a security boundary.

## Writing tests

- Name each test after its criterion, inside a `describe('<spec-slug>')`: `it('AC-3: …')`. Then `grep -rn "AC-3:" packages` finds the proof.
- A test that spawns git or repo scripts passes `env: cleanEnv()` from `@ai-bootstrap/test-utils`. Git exports `GIT_DIR` and `GIT_INDEX_FILE` to hooks, so without it a test's temporary repo acts on the real one, and only under `git commit`.
- Code that refuses or filters (a hook, the network guard, an input check) needs a test for what it must let through, as well as for what it must refuse. A guard that refuses everything passes every refusal test: job-alerts #44 fixed one that blocked every public website. Use an ordinary, real-world value in the "lets through" test.
- A package whose unit tests start processes sets `testTimeout` and `hookTimeout` to `30_000` in its `vitest.config.ts`, as `packages/harness` and `packages/test-utils` do. The first start of a program on a CI runner can take longer than Vitest's defaults (5 s for a test, 10 s for a hook).
- A test that needs git makes its own temporary repository (`git init`, with `env: cleanEnv()`). It never reads the checkout's history or `.git`: `copyRepo()` leaves `.git` out, so such a test passes in `pnpm check` and fails in the e2e drills (ai-bootstrap #21, and #69 here).
- Decide how far a check goes before you write it. For one that prevents accidents and is not a security boundary, cover the forms the template, an agent or a real PR produces. Refuse input it can't read for certain, or list it as a known gap; don't add a rule for each rare form. If it must read a real format such as Markdown, compare it with a real parser on random input before it merges, or use that parser: this is how job-alerts found its later gaps. The PR verdict parser took six fix PRs in ai-bootstrap and 26 port PRs in its copies in two days, for forms that reviewers found.
- Never break files in the real checkout. Drills use `copyRepo()` from `packages/harness/src/sandbox.ts`.

## Adding a package's tests

A new package under `packages/` needs:

- `typecheck` and `test` scripts in `package.json` (`pnpm check` fails without them);
- `"@ai-bootstrap/test-utils": "workspace:*"` in `devDependencies`, then `pnpm install`;
- a `vitest.config.ts` with the guard:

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

- optionally, a `test:e2e` script. `pnpm test:e2e` runs it in CI.

## Adding the optional tiers

**Fixture tier:** put saved inputs in `test/fixtures/<source>/`, with a short `README.md` saying where each came from and when. Add a test that loads every fixture and checks it parses, so a broken fixture fails in `pnpm check`.

**Integration tier:** write a spec first. Typically:

- services in `docker-compose.yml` on non-default host ports, so they don't clash with local installs;
- a `vitest.int.config.ts` that includes `test/**/*.int.test.ts` and does not load the guard;
- a `test:int` script per package, a root `pnpm test:int`, and a CI job that starts the services.
