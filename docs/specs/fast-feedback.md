---
status: implemented
phase: harness
packages: [root, harness]
---

# fast-feedback: one check command

Covers harness Layer 3.

## Problem

Agents need one cheap way to check a change that works the same in the terminal, the pre-commit hook and CI.

## Scope

**In:**

- `pnpm check` at the root.
- Pinned toolchain: `.nvmrc` (Node 26 since 2026-12-26, first Node 22) and the `packageManager` field (pnpm 12 since 2027-01-01, first pnpm 10).
- Workspaces from `packages/*`, picked up with no root config change.
- `packages/harness`: a dev-only package for harness tests, with its own `AGENTS.md`.
- Pre-commit hook through `simple-git-hooks`.
- CI `check` job on PRs and on pushes to `main`.
- Tests for harness-foundation AC-1 to AC-7.

**Out:**

- Integration and e2e tiers, network guard, `cleanEnv()` → test-pyramid (Layer 4). The drills below get a local `cleanEnv()` that Layer 4 moves to a shared helper.
- AI reviewer, PR template, CODEOWNERS, ruleset → pr-loop (Layer 9).
- Claude Code hooks → hooks (Layer 7).

## Behaviour

- `pnpm check` runs `format:check` (Prettier), then `lint` (ESLint), then `typecheck` (`tsc -b`), then `test` (Vitest), across all workspaces. It stops at the first failure, exits non-zero, and the output names the failing file.
- Target: 60 s or less on a warm machine.
- `pnpm test:e2e` (first `pnpm test:harness-e2e`) runs the slow drills (AC-2 to AC-7) that create a throwaway package, break it and run the real check. It is not part of `pnpm check`.
- The pre-commit hook runs `pnpm check`.
- CI installs with `--frozen-lockfile`, reads Node from `.nvmrc`, and uses `actions/checkout` v7 or later (the repo uses SHA-256 object IDs).

## Acceptance criteria

- **AC-1:** Given a clean tree, when `pnpm check` runs, then it exits 0. — `packages/harness/test/check.e2e.test.ts`
- **AC-2:** Given a new `packages/tmp-x` with a format error, when `pnpm check` runs, then it exits non-zero, the output names the file, and lint, typecheck and test do not run. — `packages/harness/test/check.e2e.test.ts`
- **AC-3:** Given a lint error, the same, and typecheck and test do not run. — same file
- **AC-4:** Given a type error, the same, and test does not run. — same file
- **AC-5:** Given a failing test, then `pnpm check` exits non-zero and names the test file. — same file
- **AC-6:** Given a new package under `packages/`, when `pnpm check` runs, then it is checked with no root config edit. — same file
- **AC-7:** Given a staged file that fails the check, when `git commit` runs, then the commit is blocked and HEAD is unchanged. — same file
- **AC-8:** Given `.github/workflows/ci.yml`, when parsed, then the `check` job runs on `pull_request` and on `push` to `main`, uses `actions/checkout` v7 or later, reads `node-version-file: .nvmrc`, installs with `--frozen-lockfile`, and has `timeout-minutes` of 15 or less. — `packages/harness/test/ci.test.ts`
- **AC-9 (live procedure):** After merge, a human runs `gh run list --workflow ci.yml --branch main --limit 1` and sees `completed success`. The run URL and the `check` step's duration are recorded below.

## Slices

Added 2027-01-01, when the spec left `LEGACY_UNSLICED`. Everything was built in one PR, the template's #2, before slices existed, so this is how it would be split today.

| #   | ACs                          | What ships                                                                                                      | Est. core lines |
| --- | ---------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-6, AC-7, AC-8, AC-9 | Walking skeleton: `pnpm check` over every workspace package, run by the pre-commit hook and the CI `check` job. | 400             |
| 2   | AC-2, AC-3, AC-4, AC-5       | The check stops at the first failing step and names the file, with a drill for each step.                       | 200             |

## Open questions

None open.

## Decisions

- 2026-12-09: Formatter is Prettier (default accepted).
- 2026-12-09: Git hook tool is `simple-git-hooks` (default accepted).
- 2026-12-09: The slow drills live in `pnpm test:harness-e2e`, outside `pnpm check` (default accepted). They run in CI.
- 2026-12-09 (implementation; approved by the product owner after PR #2 merged): `pnpm check` starts with a `packages` step that fails if a workspace package lacks a `typecheck` or `test` script. Without it, `pnpm -r run` skips such a package silently, which would break AC-6 quietly.
- 2026-12-09 (implementation): TypeScript is pinned to 6.0.3, not 7.x, because typescript-eslint 8.75 supports `>=4.8.4 <6.1.0`.
- 2026-12-09 (implementation): `docs/harness-bootstrap-prompt.md` is excluded from Prettier, so the original brief stays verbatim.
- 2026-12-26: Node 26 replaces Node 22, to match the template and the other projects. Node 26 is the active LTS until 2027-10-20; Node 22 support ends 2027-04-30 ([schedule](https://github.com/nodejs/Release)). No criterion changes. CI still gets pnpm through `corepack enable`, which Node 25 and later do not ship, so it relies on the runner image's own copy.
- 2027-01-01: pnpm 12 replaces pnpm 10, with the other outdated pins: ESLint, typescript-eslint, Prettier, globals, and `actions/setup-node` v7 in every workflow, `publish.yml` included. Ported from the template's #157, which Sam asked for there. TypeScript stays at 6.0.3: typescript-eslint 8.79 still needs `<6.1.0`. pnpm 11 and later read only registry and auth settings from `.npmrc`, so `saveExact` and `engineStrict` move to `pnpm-workspace.yaml` and `.npmrc` goes. `ci.yml` and `publish.yml` install the `packageManager` version with `npm install -g`, in place of `corepack enable`. `ignoredBuiltDependencies` becomes `allowBuilds`, with the same packages blocked. `verifyDepsBeforeRun` is `false`: pnpm 12 would otherwise install before any script, which the sandbox blocks. `pnpm check` passes `--stream`, so each line still names its package. No criterion changes.
- 2027-01-01: `scripts/check.mjs` no longer clears `npm_config_reporter` and `npm_config_loglevel` for its steps. pnpm 12 doesn't pass `-s` on to scripts and doesn't read those two names, so the code did nothing. The AC-4 drill still runs `pnpm -s check`. No criterion changes. Ported from the template's #160.
- 2027-01-01: the `stop-check` hook (`docs/specs/hooks.md`) runs `pnpm check` only, with no `corepack pnpm check` fallback: Node 26 ships no corepack, so the warning blamed a missing corepack when pnpm was missing. Without pnpm on the `PATH`, it warns and allows the stop, even where an older Node's corepack could have run the check. No criterion changes. Ported from the template's #160.

## Dependencies

- harness-foundation merged.

## Verification (2026-12-09, cloud container, Node 22.23.5, pnpm 10.28.0)

| Run                                      | Result                                                                                                                                                                                                                                                                              |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fast tests before implementation         | Failed: `src/` modules missing (expected).                                                                                                                                                                                                                                          |
| `pnpm check`, warm, 3 runs               | Passed in 3.9 s, 3.6 s, 3.7 s. Steps: packages 0.0 s, format 0.8 s, lint 1.0 s, typecheck 1.1 s, test 0.8 s.                                                                                                                                                                        |
| `pnpm test:harness-e2e` (AC-1 to AC-7)   | 7 passed in 24 s.                                                                                                                                                                                                                                                                   |
| First drill run                          | 5 failed: the drill's own `tsconfig.json` fixture was not Prettier-formatted, so format failed first. Fixed the fixture; the check itself was unchanged.                                                                                                                            |
| Drills run as `pnpm -s test:harness-e2e` | 3 failed: `pnpm -s` exports `npm_config_reporter=silent`, and the nested `pnpm -r run` then hid tool errors, so `pnpm -s check` failed without saying why. Fixed in `scripts/check.mjs`. The AC-4 drill now also runs `pnpm -s check`; it fails without the fix and passes with it. |
| Final run                                | `pnpm check` passed; `pnpm test:harness-e2e` 7 passed in 26 s.                                                                                                                                                                                                                      |

## Live procedure results

AC-9 (2026-12-09): passed.

- Command: `gh run list --workflow ci.yml --branch main --limit 1` → `completed success`.
- Run: https://github.com/sbush92/ai-bootstrap/actions/runs/48231421515 (push of merge commit `2d6d1d74`, PR #2).
- Durations: install 2 s, `pnpm check` 6 s, harness drills 34 s, whole job 48 s.
- The PR run before merge was also green: https://github.com/sbush92/ai-bootstrap/actions/runs/48231290451 (check 5 s, drills 26 s).
