---
spec: docs/specs/conflict-autofix.md
---

# conflict-autofix: handoff

## Plan

Approved 2026-12-22 by Sam (slice 1 only, with the spec amendment dated the same day, split into two PRs).

- PR 1 of slice 1: the spec amendment, and `scripts/merge-tree.mjs`. It exports `mergeTools(fail)`, which returns `{ git, requireMergeTree, conflictPaths }`, moved unchanged from `scripts/pr-conflicts.mjs`. Each script passes its own `fail`, so its prefix and exit 2 stay its own. Proof: `pr-conflicts.test.ts`, unedited.
- PR 2 of slice 1 (AC-1 to AC-5):
  - Tests: `packages/harness/test/conflict-autofix.test.ts` (AC-1, AC-2: temp SHA-256 repo), `packages/harness/test/conflict-autofix-docs.test.ts` (AC-3, AC-4: parsed YAML and docs), and three added `LIMIT_PATTERNS` entries in `guardrails.test.ts`, one for each new Limits row. AC-5 is a live procedure after merge.
  - `scripts/conflict-autofix.mjs` on top of `mergeTools`; `conflict:autofix` in `package.json`.
  - `.github/workflows/conflict-autofix.yml`: jobs `find` and `fix`. `fix` is skipped when the list is empty, sets `fail-fast: false`, and checks out with `persist-credentials: false`. The Claude step has `continue-on-error: true`. The last step labels only a PR that really conflicted, and checks the `origin/main` commit that this run merged. Branch, file names and the `pr` input reach shell steps only through `env`.
  - `AGENTS.md`, `docs/setup.md`, `open-pr` step 11 (label removal after the push), `packages/harness/AGENTS.md`, the spec index.
- Slice 2 (AC-6, AC-7), approved 2026-12-23 by Sam, about 200 core lines:
  - Tests, all in a new `packages/harness/test/specs.test.ts`, `describe("conflict-autofix")`. AC-6: the real `docs/specs` passes; in a temp copy, two swapped rows give `docs/specs/README.md: Index rows must be in slug order (<smaller> before <larger>)`, and a padded row gives an error naming its slug. AC-7: a temp git repo (`cleanEnv()`) whose `main` has the real README; branches `a` and `b` each insert one row at its place in slug order, without re-sorting, and run the README through Prettier with the repo's config before committing (realigning the table is what conflicts today; one new slug is longer than every listed one). `git merge-tree --write-tree a b` exits 0; a control with two rows in the same gap exits 1. Also AC-7: the README Workflow and `write-spec` step 9 say "in slug order".
  - `checkSpecIndex()` in `packages/harness/src/specs.ts` reports both, from the raw lines (`tableUnder()` trims cells). It compares slugs by code unit, not `localeCompare`.
  - `docs/specs/README.md`: the rows sorted and unpadded under `<!-- prettier-ignore -->`, no status text changed.
  - Docs: README Workflow step 2, `write-spec` steps 9 and 10, `packages/harness/AGENTS.md`.
  - The slice 1 follow-ups (missing tests, spec text behind the 2026-12-22 decisions) are not in this slice.

Risks: the Claude GitHub App may be refused a push that carries workflow changes (the PR then gets the label); a delete/modify conflict may end up labelled, because `git rm` isn't allowed; the app's push starting CI is unproven until AC-5.

## Slices

| #   | State  | Branch                       | PR       |
| --- | ------ | ---------------------------- | -------- |
| 1   | merged | claude/project-thread-awc0g8 | #67, #69 |
| 2   | merged | claude/project-thread-x1z85g | #84      |

## Next session

Every slice is merged, and the slice 1 follow-ups (missing tests, spec text, status `implemented`) are done. No `Build slice` start line is left. Start line: `Port conflict-autofix to job-alerts`, then the same for Portfolio, one new session each (`port-template`).

Read: the spec, this file, `scripts/conflict-autofix.mjs`, `scripts/merge-tree.mjs`, `.github/workflows/conflict-autofix.yml` and its two tests.

Lessons:

- `claude-code-action` accepts only `workflow_dispatch`, `repository_dispatch`, `schedule` and `workflow_run` as automation events. Check an action's docs for the event before a spec fixes its trigger.
- `cross-pr-conflicts.test.ts` checks that the first `gh api` in `open-pr` step 11 follows the merge, so the label removal goes after the push.
- Limits row names must not contain "CI reviewer" or "CI fix rounds": existing tests find rows by those words.
- Compare slugs by code unit (`<`), not `localeCompare`, which may ignore hyphens and order `pr-loop` and `pre-push-review` the other way.
- The label step's shell script is tested by running it from the parsed workflow, with stub `gh` and `jq` and git's `insteadOf` pointing GitHub at a temp repo.
