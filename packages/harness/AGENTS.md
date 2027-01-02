# packages/harness

Dev-only tests that check the harness configuration itself. Nothing imports this package.

## Commands

```sh
pnpm --filter @ai-bootstrap/harness test       # fast tests (also run by pnpm check)
pnpm test:e2e                                  # slow drills, from the repo root
```

## Map

| Path                          | What it is                                                                                    |
| ----------------------------- | --------------------------------------------------------------------------------------------- |
| `src/repo.ts`                 | `repoRoot`: absolute path of the repository root.                                             |
| `src/markdown.ts`             | Frontmatter, heading and table parsers for the docs tests.                                    |
| `src/specs.ts`                | `checkSpecIndex()`, `checkSpecSlices()`, `checkSpecEvidence()`, `checkGoldenSlice()`.         |
| `src/packages.ts`             | Package checks: network guard loaded, one `cleanEnv`, no harness imports.                     |
| `src/models.ts`               | `checkModels()`: agents and Claude workflows match `docs/models.md`.                          |
| `src/handoffs.ts`             | `checkHandoffs()`: handoff spec, sections, slice rows; `spec: none` needs `Now:`; none stale. |
| `src/skills.ts`               | `checkSkills()`: skill frontmatter, sections, backticked repo paths exist.                    |
| `src/mcp.ts`                  | `checkMcpConfig()`: per-server read-only rules for `.mcp.json`.                               |
| `src/credentials.ts`          | `TOKEN_SHAPES` and `scanCredentials()`. `mcp.ts` takes its prefixes from here.                |
| `src/guardrails.ts`           | `checkGuardrails()`: sandbox and permission rules in `.claude/settings.json`.                 |
| `src/context-budget.ts`       | `checkContextBudget()`: `AGENTS.md` size cap and re-reads; `.claude/rules/` `paths:`.         |
| `src/sandbox.ts`              | `copyRepo()`: throwaway copy of the repo (no `.git`, `node_modules` is a folder of links).    |
| `test/*.test.ts`              | Fast tests. Run in `pnpm check`.                                                              |
| `test/*.e2e.test.ts`          | Slow drills. Run in `pnpm test:e2e` and CI.                                                   |
| `test/hooks-helpers.ts`       | `runHook()` runs `.claude/hooks/run.sh` like Claude Code; fixture loaders.                    |
| `test/fixtures/hooks/`        | Guard deny and allow cases, and the `review-record` transcript.                               |
| `test/fixtures/mcp/`          | Hand-written good and bad `.mcp.json` configs; `cases.json` lists the bad ones.               |
| `test/fixtures/guardrails/`   | Bad `.claude/settings.json` variants; `cases.json` lists them.                                |
| `test/fixtures/pr-loop/`      | PR bodies for `scripts/pr-spec-path.mjs`; `spec-lines.json` lists the cases.                  |
| `test/fixtures/retro/`        | `--input` JSON for `scripts/retro-collect.mjs`; `README.md` lists the expected counts.        |
| `test/fixtures/slices/`       | Spec directories for `checkSpecSlices()`; `README.md` lists the cases.                        |
| `test/fixtures/evidence/`     | A spec that passes `checkSpecEvidence()`; the test edits it per error case.                   |
| `test/fixtures/golden-slice/` | Project roots for `checkGoldenSlice()`; `README.md` lists the cases.                          |
| `test/golden-slice.test.ts`   | The golden slice's own test: the example spec's slice 1 (`docs/examples/golden-slice/`).      |
| `test/fixtures/setup-check/`  | Fake `gh` and recorded `gh api` scenarios for `scripts/setup-check.mjs`; see its `README.md`. |
| `test/fixtures/template-sync` | A sync ledger and `--input` JSON for `scripts/template-sync.mjs`.                             |
| `test/fixtures/pr-queue/`     | Fake `gh` and a ready PR for `scripts/pr-queue.mjs`; see its `README.md`.                     |
| `vitest.config.ts`            | Fast config: excludes `*.e2e.test.ts`.                                                        |
| `vitest.e2e.config.ts`        | Drill config: long timeouts, one file at a time.                                              |

## Specs

- `docs/specs/harness-foundation.md` → `test/foundation.test.ts`
- `docs/specs/fast-feedback.md` → `test/ci.test.ts`, `test/check.e2e.test.ts`
- `docs/specs/subagents.md` → `test/agents.test.ts` (checker: `src/agents.ts`)
- `docs/specs/refactor-step.md` → `test/refactor-step.test.ts`, `test/refactor-check.test.ts`, `test/agents.test.ts` (checker: `src/agents.ts`; script: `scripts/refactor-check.mjs`; file: `.claude/agents/refactorer.md`; skill: `implement-spec`)
- `docs/specs/skills.md` → `test/skills.test.ts` (checker: `src/skills.ts`)
- `docs/specs/hooks.md` → `test/hooks-*.test.ts`, `test/hooks-*.e2e.test.ts` (hooks: `.claude/hooks/`)
- `docs/specs/pre-push-review.md` → `test/hooks-review.test.ts`, `test/hooks-config.test.ts`, `test/hooks-launcher.test.ts`, `test/pre-push-review.test.ts` (hooks: `review-record`, `review-gate`)
- `docs/specs/cross-pr-conflicts.md` → `test/pr-conflicts.test.ts`, `test/cross-pr-conflicts.test.ts` (script: `scripts/pr-conflicts.mjs`; workflow: `.github/workflows/pr-conflicts.yml`; skill: `open-pr`)
- `docs/specs/agent-queue.md` → `test/pr-queue.test.ts`, `test/pr-queue-docs.test.ts`, edits in `test/pr-queue-edits.ts`, `test/hooks-merge.test.ts` (script: `scripts/pr-queue.mjs`; hook: `merge-guard`)
- `docs/specs/conflict-autofix.md` → `test/conflict-autofix.test.ts`, `test/conflict-autofix-docs.test.ts`, `test/specs.test.ts` (checker: `src/specs.ts`; script: `scripts/conflict-autofix.mjs`; workflow: `.github/workflows/conflict-autofix.yml`; skill: `open-pr`)
- `docs/specs/review-verdicts.md` → `test/review-verdicts.test.ts`, `test/pr-queue.test.ts` (scripts: `scripts/review-verdicts.mjs`, `scripts/pr-verdicts.mjs`, `scripts/security-paths.mjs`; workflows: `.github/workflows/review-verdicts.yml`, `.github/workflows/ai-review.yml`; list: `.github/security-paths.txt`; skill: `open-pr`)
- `docs/specs/merge-main-before-push.md` → `test/hooks-review.test.ts`, `test/merge-main-before-push.test.ts` (hook: `review-gate`; skill: `open-pr`)
- `docs/specs/model-selection.md` → `test/models.test.ts` (checker: `src/models.ts`; file: `docs/models.md`)
- `docs/specs/mcp.md` → `test/mcp.test.ts`, `test/mcp-config.test.ts` (checker: `src/mcp.ts`)
- `docs/specs/pr-loop.md` → `test/pr-loop.test.ts`, `test/pr-spec-path.test.ts` (script: `scripts/pr-spec-path.mjs`)
- `docs/specs/guardrails.md` → `test/guardrails.test.ts`, `test/credentials.test.ts` (checkers: `src/guardrails.ts`, `src/credentials.ts`)
- `docs/specs/learning-loop.md` → `test/retro.test.ts`, `test/retro-collect.test.ts` (also proves vertical-slices AC-10), `test/retro-collect.e2e.test.ts` (script: `scripts/retro-collect.mjs`)
- `docs/specs/agent-commits.md` → `test/retro-collect.test.ts`, `test/skills.test.ts`
- `docs/specs/retro-collect-accuracy.md` → `test/retro-collect.test.ts` (script: `scripts/retro-collect.mjs`)
- `docs/specs/retro-collect-week.md` → `test/retro-collect.test.ts`, `test/retro.test.ts` (script: `scripts/retro-collect.mjs`; workflow: `.github/workflows/retro.yml`; skill: `retro`)
- `docs/specs/setup-check.md` → `test/setup-check.test.ts` (script: `scripts/setup-check.mjs`)
- `docs/specs/vertical-slices.md` → `test/vertical-slices.test.ts`, `test/slice-size.test.ts`, `test/golden-slice.test.ts` (checker: `src/specs.ts`; scripts: `scripts/slice-size.mjs`, `scripts/core-lines.mjs`)
- `docs/specs/slice-sizing.md` → `test/slice-size.test.ts`, `test/slice-sizing.test.ts` (scripts: `scripts/slice-size.mjs`, `scripts/core-lines.mjs`)
- `docs/specs/template-sync.md` → `test/template-sync.test.ts`, `test/skills.test.ts` (script: `scripts/template-sync.mjs`; skill: `port-template`)
- `docs/specs/session-per-slice.md` → `test/session-per-slice.test.ts` (checker: `src/handoffs.ts`; skills: `implement-spec`, `open-pr`)
- `docs/specs/approval-rules.md` → `test/approval-rules.test.ts`, `test/pr-queue-docs.test.ts`, `test/vertical-slices.test.ts` (skills: `implement-spec`, `open-pr`; hook: `merge-guard`)
- `docs/specs/grill-me.md` → `test/grill-me.test.ts`, `test/skills.test.ts` (skill: `grill-me`; template: `docs/briefs/_template.md`)
- `docs/specs/context-budget.md` → `test/context-budget.test.ts` (checkers: `src/context-budget.ts`, `src/guardrails.ts`)
- `docs/specs/commit-conventions.md` → `test/commit-subject.test.ts`, `test/skills.test.ts`, `test/retro-collect.test.ts`, `test/pr-title-workflow.test.ts` (script: `scripts/commit-subject.mjs`; hook: `commit-msg` in `package.json`; skill: `open-pr`; workflow: `.github/workflows/pr-title.yml`)
- `docs/specs/usage-handoff.md` → `test/usage-watch.test.ts`, `test/handoffs.test.ts`, `test/handoffs-cli.test.ts`, `test/skills.test.ts` (checker: `src/handoffs.ts`; script: `scripts/handoffs.mjs`; hooks: `usage-watch`, `statusline`; skill: `resume`)
- `docs/specs/public-launch.md` → `test/public-launch.test.ts` (workflow: `.github/workflows/publish.yml`; file: `packages/web/wrangler.json`, `packages/web/public/_headers`)
- `docs/specs/test-pyramid.md` → `test/testing-doc.test.ts`, `test/test-config.test.ts`, `test/ci.test.ts`
- `docs/specs/evidence-based-recommendations.md` → `test/evidence.test.ts` (checker: `src/specs.ts`; files: `docs/evidence.md`, `docs/retros/_template.md`; skills: `write-spec`, `implement-spec`, `retro`; agents: `planner`, `reviewer`)
- `docs/specs/light-route.md` → `test/light-route.test.ts` (checker: `src/specs.ts`; scripts: `scripts/slice-size.mjs`, `scripts/security-paths.mjs`; skills: `implement-spec`, `resume`)

## Gotchas

- `tsconfig.json` has `allowJs` and `checkJs`, so the `.claude/hooks/*.mjs` that tests import are type-checked through their JSDoc.
- Vitest caches transformed modules in `node_modules/.vitest-cache`. A test written before the file it imports existed can keep failing with `Cannot find module '/…'` after the file is added; run `pnpm exec vitest --clearCache` in the package.
- Drills never break files in the real checkout. Use `copyRepo()`, and its `git()` for commits (it sets a throwaway identity and turns signing off).
- Every child process that runs git or repo scripts gets `cleanEnv()` from `@ai-bootstrap/test-utils`. Under `git commit`, git exports `GIT_INDEX_FILE` and friends; without the cleanup a temp repo acts on the real one.
- Fixture files in drills must already be Prettier-formatted, or the format step fails before the step under test.
- The drills' `tmp-x` package has no `node_modules`, so its `vitest.config.ts` loads the guard by relative path (`../test-utils/src/network-guard.ts`).
- `fetchData()` in `scripts/retro-collect.mjs` has no offline test, because the tests use `--input`. After changing it, run `pnpm retro:collect` for one week where `gh` is signed in. That takes a few minutes, so run it in the background.
