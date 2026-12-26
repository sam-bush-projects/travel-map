---
spec: docs/specs/retro-collect-accuracy.md
---

# retro-collect-accuracy: handoff

## Plan

Written and reviewed by the main session, 2026-12-26, from the merged diff of template PR 106. No `planner` run: the template's plan already covers every file, and the script and its tests were identical here before the port.

AC → test map. All in `packages/harness/test/retro-collect.test.ts`, `describe("retro-collect-accuracy")`, fixture `accuracy.json`:

| AC   | Test                                                                                         | Before the fix |
| ---- | -------------------------------------------------------------------------------------------- | -------------- |
| AC-1 | a two-parent commit by a human counts in neither column and sets no `human fix`              | fails          |
| AC-1 | a one-parent human commit titled `Merge duplicate rows` counts as human, flagged `human fix` | passes (guard) |
| AC-2 | a cancelled run counts under CI runs but is not red                                          | fails          |
| AC-2 | `failure` and `timed_out` are both red and set `red CI`                                      | passes (guard) |
| AC-3 | a Dependabot commit after an agent commit counts in neither column, in any email case        | fails          |
| AC-4 | a backslash before a pipe in a title is escaped; the row has as many cells as the header     | fails          |
| AC-5 | live procedure, after merge                                                                  | n/a            |

- **Tests first:** the fixture, its README and the tests. The `cells()` helper reads `\` and the next character as one unit. In learning-loop AC-1, only the red runs of #102 and the totals line change, as the spec allows.
- **Source:** `scripts/retro-collect.mjs`.
- **Docs:** pointers in `docs/specs/learning-loop.md` Behaviour (no criterion changes), the Specs list in `packages/harness/AGENTS.md`, an AC-5 row in `docs/setup.md`, the ledger.
- **Left out:** the bootstrap prompt, as in earlier ports.

## Slices

| #   | State     | Branch                         | PR  |
| --- | --------- | ------------------------------ | --- |
| 1   | in review | `claude/project-thread-hb8w89` | #42 |

## Next session

No slice is left to build.

Start line: `Record the AC-5 live check of docs/specs/retro-collect-accuracy.md`, in a new session from latest main, after the PR merges.

Read: AC-5 in the spec and its row in `docs/setup.md`. Then record the result in both, and set the spec to `implemented`.

Lessons: a file copied from another repo's folder can carry that repo's approval. Set the status and Decisions for this repo by hand.
