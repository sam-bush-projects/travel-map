---
status: implemented # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
evidence-date: 2026-12-26
---

# retro-collect-accuracy: count only real hand fixes and real CI failures

## Problem

`pnpm retro:collect` flags PRs that need no attention, so the maintainer's retro starts from the wrong list. In the 26 PRs merged here from 2026-12-25 to 2026-12-26, 13 of 14 red runs were only cancelled; the one real failure is on PR 13. So 12 of the 13 `red CI` flags are false. The 8 merge commits in those PRs count as agent work. The collector would also count an "Update branch" merge or a Dependabot commit as human work, and a `\` before a pipe in a title breaks the table. Neither has happened here yet. Ported from the template's spec of the same name (`sam-bush-projects/ai-bootstrap` PRs 104 and 106).

## Scope

**In:** changes to `scripts/retro-collect.mjs`:

- merge commits are left out of the commit counts and the `human fix` flag;
- a cancelled run is not a red run;
- a bot author's commit is not a human commit;
- `\` is escaped before `|` in a table cell.

**Out:** (each item says where it goes instead)

- Telling an expected failure from a real one → the retro reads the log; the API has no such field.
- A column for bot commits → not needed; they need no retro.
- PRs closed without merging → the retro looks for them by hand.
- Re-counting past retros → past retro files are not edited. Their numbers can't be compared with the next retro's.

## Behaviour

- **Merge commit:** a commit with two or more entries in the REST `parents` list, whoever made it. It counts in neither column and never sets `human fix`. A commit with no `parents` field is not a merge.
- **Red run:** conclusion `failure` or `timed_out`. A `cancelled` run still counts under CI runs.
- **Bot commit:** the author email ends with `[bot]@users.noreply.github.com`, ignoring case. It counts in neither column.
- CI runs on merge and bot commits still count.
- **Cells:** `\` becomes `\\` first, then `|` becomes `\|`.
- The columns, the format of the totals line and the exit codes do not change.
- The learning-loop AC-1 test has a cancelled run in its fixture, so its expected red runs go from 2 to 1 for #102 and in the totals line. No other expected value and no learning-loop criterion changes. The learning-loop Behaviour lines on commits and red runs get a pointer to this spec.

## Acceptance criteria

Test file: `packages/harness/test/retro-collect.test.ts`. Fixtures: `packages/harness/test/fixtures/retro/`.

- **AC-1:** Given a PR with one agent commit, then a merge commit (two `parents`) with a human author, when the collector runs, then its row shows 1 agent commit, 0 human commits and no `human fix` flag. Given a one-parent human commit titled `Merge duplicate rows` after an agent commit, then it counts as 1 human commit and the row is flagged `human fix`. — `retro-collect.test.ts`
- **AC-2:** Given a PR whose check runs are one `success` and one `cancelled`, then its row shows 2 CI runs, 0 red runs and no `red CI` flag. Given one `failure` and one `timed_out`, then it shows 2 red runs and the flag. — `retro-collect.test.ts`
- **AC-3:** Given a PR with an agent commit, then a commit by `49699333+dependabot[bot]@users.noreply.github.com`, then its row shows 1 agent commit, 0 human commits and no `human fix` flag. — `retro-collect.test.ts`
- **AC-4:** Given a PR titled `Escape a\|b`, then its Title cell is `Escape a\\\|b` and the row has as many cells as the header. — `retro-collect.test.ts`
- **AC-5 (live procedure):** After merge, run `pnpm retro:collect --since 2026-12-25` where `gh` is signed in. Expected: PRs 4, 5, 9, 16, 31, 32, 33, 34, 36, 37, 38 and 39 show 0 red runs and no `red CI` flag; PR 13 still shows 1 red run and the flag; PRs 7, 12, 35 and 39 show 1 agent commit, PRs 11 and 33 show 2, and PR 10 shows 3, because their merge commits no longer count. Results recorded below.

## Slices

| #   | ACs                          | What ships                                                         | Est. core lines |
| --- | ---------------------------- | ------------------------------------------------------------------ | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the four counting fixes and their fixture tests. | 250             |

## Open questions

None open.

## Decisions

- 2026-12-26: drafted from the template's spec, which Sam approved there with its defaults.
- 2026-12-26: approved by Sam, the changed red-run number in the learning-loop AC-1 test included.

## Dependencies

- learning-loop (implemented): the collector and its fixtures.
- agent-commits (implemented): how an agent commit is recognised.

## Live procedure results

Date, command, result, link.

- **AC-5, 2026-12-27: passed**, in a cloud thread with `gh` signed in, after [#42](https://github.com/sam-bush-projects/travel-map/pull/42) merged (main at `c49bc1d`). `pnpm retro:collect --since 2026-12-25`, exit 0:
  - PRs 4, 5, 9, 16, 31, 32, 33, 34, 36, 37, 38 and 39: 0 red runs, no `red CI` flag.
  - PR 13: 1 red run and the flag.
  - PRs 7, 12, 35 and 39: 1 agent commit each. PRs 11 and 33: 2. PR 10: 3.
  - Totals: 28 PRs, 45 agent commits, 0 human commits, 168 CI runs, 1 red run.
