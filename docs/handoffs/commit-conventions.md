---
spec: docs/specs/commit-conventions.md
---

# commit-conventions: handoff

## Plan

Reviewed 2026-12-27 by the main session. The spec came with the template copy, approved by Sam on 2026-12-17, and is unchanged. Each slice ports one template PR (`sam-bush-projects/ai-bootstrap`), read against this repo's files.

AC → test map. All in `packages/harness/test/`, `describe("commit-conventions")`:

| AC   | Test                                                                                                |
| ---- | --------------------------------------------------------------------------------------------------- |
| AC-1 | `commit-subject.test.ts`: typed, scoped and breaking subjects pass, and git's own subjects          |
| AC-2 | `commit-subject.test.ts`: bad subjects fail with a reason; titles get no exemption; 100 passes      |
| AC-3 | `commit-subject.test.ts`: the CLI's `--file`, `--title` and usage errors                            |
| AC-4 | `commit-subject.test.ts`: the hook entry and `AGENTS.md`; `skills.test.ts`: `open-pr` steps 5 and 8 |
| AC-5 | `pr-title-workflow.test.ts`: triggers, job, timeout, title only through `env`                       |
| AC-6 | `pr-title-workflow.test.ts`: the ruleset file's checks and the `docs/setup.md` row                  |
| AC-7 | live procedure, after slice 2 merges and the live ruleset requires `pr-title`                       |
| AC-8 | `retro-collect.test.ts`: the `follow-up` match, fixture `follow-up.json`                            |

- **Slice 1 (template #108):** code, tests and fixture as in the template. By hand: `AGENTS.md` (under its size cap, so only the `pnpm install` line is shortened), `packages/harness/AGENTS.md`, the ledger row and this file.
- **Slice 2 (template #109, with #110):** `.github/workflows/pr-title.yml`, `docs/github/ruleset-main.json`, `.claude/rules/pr.md`, `docs/setup.md` (a ruleset row and an AC-7 row), and the `setup-check` fixtures that mirror the ruleset file. `pr-loop.test.ts` then expects `check` and `pr-title`; #110 updates the text of `docs/specs/pr-loop.md` in its own PR.
  - Never `PUT` the ruleset file over the live ruleset: it can turn the merge queue off. The setup row adds `pr-title` to the live rules instead.
  - The spec makes `pr-title` a required check. For Portfolio, Sam chose not to require it. Leaving it out here changes the approved spec, so ask Sam first.

## Slices

| #   | State       | Branch                         | PR  |
| --- | ----------- | ------------------------------ | --- |
| 1   | in review   | `claude/project-thread-yh75xi` |     |
| 2   | not started |                                |     |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Build slice 2 of docs/specs/commit-conventions.md`, in a new session from latest main.

Read: this file, the spec, `.claude/rules/pr.md`, the merge queue notes in `docs/setup.md`, and template PRs 109 and 110.

Lessons:

- Worktrees share one hooks directory. After `pnpm install` here, a commit in an older worktree fails until it merges main.
- `guardrails.test.ts` pins the names of the `AGENTS.md` Limits rows, so they can't be shortened to save bytes.
