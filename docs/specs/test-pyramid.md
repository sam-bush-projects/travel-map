---
status: implemented
phase: harness
packages: [root, test-utils, harness]
---

# test-pyramid: test tiers, network guard and shared test helpers

Covers harness Layer 4.

## Problem

Agents need to know which kind of test proves a criterion, and their unit tests must never reach live sites or services. Today there is one tier (unit, plus the harness drills), nothing stops a unit test from calling the internet, and `cleanEnv()` lives inside `packages/harness`, where other packages may not import it.

## Scope

**In:**

- `docs/testing.md`: the tiers, each with a filename convention, a command and where it runs, plus the rule "pick the lowest tier that proves the criterion".
- A new dev-only package `packages/test-utils` (`@ai-bootstrap/test-utils`) holding:
  - the **network guard**, a Vitest setup file that fails any connection to a non-local host;
  - `cleanEnv()`, moved from `packages/harness`.
- Every workspace package's fast Vitest config loads the network guard. A harness test enforces it.
- The root `pnpm test:e2e` runs every package's `test:e2e` script. It replaces `pnpm test:harness-e2e`, and CI calls it.

**Out:**

- Integration tier (local database or queue in Docker, `docker compose`, `pnpm test:int`) → documented in `docs/testing.md` as the way a project adds it, but not built. This template has no services.
- Fixture format and loader → documented as optional, for projects that process external inputs. Not built: there are no inputs here.
- Browser end-to-end tests → documented. Not built: there is no UI.
- Claude Code hooks that block network commands → hooks (Layer 7) and guardrails (Layer 10).

## Behaviour

**Tiers** (`docs/testing.md`):

| Tier                   | Files                                        | Command         | Runs in        | Network             |
| ---------------------- | -------------------------------------------- | --------------- | -------------- | ------------------- |
| unit                   | `test/**/*.test.ts`                          | `pnpm check`    | pre-commit, CI | guard: local only   |
| fixture                | `test/**/*.test.ts` reading `test/fixtures/` | `pnpm check`    | pre-commit, CI | guard: local only   |
| integration (optional) | `test/**/*.int.test.ts`                      | `pnpm test:int` | CI             | local services only |
| e2e                    | `test/**/*.e2e.test.ts`                      | `pnpm test:e2e` | CI             | local only          |

**Network guard:**

- Loaded through `setupFiles` in each package's fast Vitest config.
- Wraps `net.Socket.prototype.connect`, which `http`, `https`, `tls` and `fetch` all go through.
- Allows `localhost`, `127.0.0.0/8`, `::1` and Unix sockets.
- Any other host throws an error naming the host and port and saying it was blocked by the network guard. The test fails.

**Shared helpers:**

- `cleanEnv()` is exported from `@ai-bootstrap/test-utils`. `packages/harness` imports it from there, and the old copy is deleted.
- Dependency rule: any package may depend on `@ai-bootstrap/test-utils` as a dev dependency. `test-utils` imports no workspace package.

## Acceptance criteria

- **AC-1:** Given `docs/testing.md`, when parsed, then its tier table has rows unit, fixture, integration and e2e, each with non-empty Files, Command and Runs-in cells, and the document states the "lowest tier" rule. — `packages/harness/test/testing-doc.test.ts`
- **AC-2:** Given the guard is loaded, when a test calls `fetch("https://example.com")`, then it rejects with an error containing `network guard` and `example.com:443`, and no connection is opened. — `packages/test-utils/test/network-guard.test.ts`
- **AC-3:** Given the guard is loaded, when a test calls `http.request` to `example.com` or `net.connect` to `203.0.113.1:80`, then each throws or emits an error containing `network guard` and the host. — same file
- **AC-4:** Given the guard is loaded and a local HTTP server is listening, when a test fetches it on `127.0.0.1`, on `localhost` and on `[::1]`, then each request succeeds with status 200. — same file
- **AC-5:** Given a workspace package whose fast Vitest config does not load the network guard, when the harness test runs, then it fails naming that package. The real repo passes. — `packages/harness/test/test-config.test.ts`
- **AC-6:** Given an environment with `GIT_DIR`, `GIT_INDEX_FILE`, `GITHUB_EVENT_NAME`, `GITHUB_EVENT_PATH`, `GITHUB_OUTPUT` and `PATH`, when `cleanEnv()` runs, then the `GIT_*` and `GITHUB_EVENT_*`/`GITHUB_OUTPUT` variables are gone and `PATH` is kept. — `packages/test-utils/test/clean-env.test.ts`
- **AC-7:** Given `GIT_DIR` points at one repo and a test runs `git` in a second temp repo with `cleanEnv()`, when it commits, then only the second repo gets the commit. — `packages/test-utils/test/clean-env.test.ts`
- **AC-8:** Given the packages, when scanned, then `cleanEnv` is defined only in `packages/test-utils`, and no package imports from `packages/harness`. — `packages/harness/test/test-config.test.ts`
- **AC-9:** Given the root `package.json` and CI workflow, then `test:e2e` runs `pnpm -r --if-present run test:e2e`, CI runs `pnpm test:e2e`, and `test:harness-e2e` no longer exists. — `packages/harness/test/ci.test.ts`

## Open questions

- Where do shared test helpers live? → default: a new `packages/test-utils`. The alternative is keeping them in `packages/harness`, but other packages may not import harness code.
- Rename `pnpm test:harness-e2e` to a generic `pnpm test:e2e`? → default: yes, so a project's own e2e tests join the same command and CI step.
- Can a single test opt out of the guard? → default: no. A test that needs a real service belongs in the integration tier, whose config does not load the guard.
- Should the guard also block DNS lookups? → default: no. Blocking connections is enough, and DNS-only code is rare in tests.

## Decisions

- 2026-12-09: Spec approved by the product owner with all four defaults:
  - shared test helpers live in a new `packages/test-utils`;
  - `pnpm test:harness-e2e` becomes `pnpm test:e2e`;
  - no per-test opt-out of the network guard (real services go in the integration tier);
  - the guard blocks connections, not DNS lookups.
- 2026-12-27 (agent's port of template #127, listed under its PR's Risks): unit tests and their setup hooks in `packages/harness` and `packages/test-utils` get 30 s each instead of Vitest's defaults (5 s and 10 s). Many start `git`, `sh` or `node`, and in the template's CI run 52001112500 (attempt 1) the hooks AC-2 test took 8.6 s although the same kind of start took under 0.1 s right after it. The criteria are unchanged.

## Dependencies

- fast-feedback (implemented).

## Verification (2026-12-09, cloud container, Node 22.23.5, pnpm 10.28.0)

| Run                                    | Result                                                                                                                                                                     |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New tests before implementation        | All failed for the expected reason: `src/` modules, `docs/testing.md` and `test:e2e` missing.                                                                              |
| First guard run                        | AC-3 (`http.request`) failed: `http` passes the URL path as `path`, and the guard took any `path` as a Unix socket. Fixed: a Unix socket has a `path` and no host or port. |
| First AC-8 run on the real repo        | Failed on its own fixture strings in `test-config.test.ts`. Fixed: the definition scan covers each package's `src/` only.                                                  |
| Guard removed from `test-utils` config | AC-2 and AC-3 failed, then passed with the guard restored.                                                                                                                 |
| `pnpm check`                           | Passed: packages 0.0 s, format 1.0 s, lint 1.0 s, typecheck 2.0 s, test 1.4 s.                                                                                             |
| `pnpm test:e2e`                        | 7 harness drills passed in 35 s.                                                                                                                                           |

**Deviation (approved by the product owner, 2026-12-09):** this container has no IPv6, so AC-4's `[::1]` case cannot get a 200 here. The test asserts a 200 when `::1` is available (as on GitHub runners), and otherwise asserts that the connection fails for a reason other than the guard. The criterion text is unchanged.

## Merge record

- 2026-12-09: Merged in PR #4 (merge commit `d94e790`). CI on `main` passed: https://github.com/sbush92/ai-bootstrap/actions/runs/48235096772
- The change's own commit `118f4f6` carries the wrong message ("Record fast-feedback AC-9 and mark the spec implemented"). History on `main` is not rewritten.
