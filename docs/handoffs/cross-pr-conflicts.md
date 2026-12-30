---
spec: docs/specs/cross-pr-conflicts.md
---

# cross-pr-conflicts: handoff

## Plan

Approved 2026-12-17 by Sam (slice 1 and slice 2 plans, every question at its default).

Spec: docs/specs/cross-pr-conflicts.md.

- Slice 1 (AC-1, AC-2, AC-3): `scripts/pr-conflicts.mjs` behind `pnpm pr:conflicts`; `open-pr` steps 7 and 11 run it after the main merge and before the push; AGENTS.md Commands and Architecture map. Tests: `test/pr-conflicts.test.ts`, `test/cross-pr-conflicts.test.ts`.
- Slice 2 (AC-4, AC-5, AC-6): `--all --json` (JSON key is the PR number for `origin/pr/<n>`, else the ref name; cells show `#<n>`; stacked pairs skipped; `--all` needs `--json` and takes no `--head`); `.github/workflows/pr-conflicts.yml` (checks out the default branch, `setup-node` from `.nvmrc`, `gh api --paginate` and `jq`, no pnpm or npm, comment step skipped for forks, one `<!-- pr-conflicts -->` comment per PR); `docs/setup.md` AC-6 pending row; AGENTS.md map row, Pull requests bullet, Commands line.
- Slice 3 (AC-7, AC-8): `merge_group` trigger in `ci.yml`, `docs/github/ruleset-merge-queue.json` (left off), its setup row and AGENTS.md Pull requests text; AC-8 only if Sam turns the queue on, else `not run: queue left off`. Run the `planner` for slice 3 only.
- Slice 4 (AC-5, AC-9), ported from ai-bootstrap PR 148 and reviewed 2026-12-30 by the main session: `.github/workflows/pr-conflicts.yml` only.
  - Concurrency: group `pr-conflicts`, `queue: max`, no `cancel-in-progress` key. Its AC-5 test changes with the spec. The Slices table lists AC-5 under slice 2 only, because `checkSpecSlices()` allows a criterion in one slice.
  - Find step: fetch each PR's ref on its own, up to 3 tries with `sleep 5` between them. A PR that still fails is left out of the refs passed to the script, and the job summary names it. Write the PRs that were not checked (left out, or in `mainConflicts`) to a file.
  - Comment step: no API write for a PR in that file.
  - AC-9 test: runs the two `run` scripts from the parsed YAML with `bash` in a temp directory, with stub `gh`, `git`, `node` and `sleep` first on `PATH`. The real `jq` runs.
  - Text only: the comment in `scripts/pr-queue.mjs` (`checkReasons`). Its behaviour stays.

Risks: slice 2's own PR runs main's script, which has no `--all` yet, so its first `pr-conflicts` run fails (advisory, not required).

## Slices

| #   | State     | Branch                       | PR  |
| --- | --------- | ---------------------------- | --- |
| 1   | merged    | claude/project-thread-j958fa | #49 |
| 2   | merged    | claude/project-thread-8umeig | #54 |
| 3   | merged    | claude/project-thread-0llc8w | #65 |
| 4   | in review | claude/project-thread-eyroa9 |     |

## Next session

No slice is left to build. Start line: `Run AC-6 and AC-8 of docs/specs/cross-pr-conflicts.md`, in a new session from latest main (once slice 4 is merged; the queue is on, so both can run then).

Now: branch claude/project-thread-eyroa9, nothing uncommitted, last `pnpm check` passed, next action merge slice 4's PR, then mark slice 4 merged and run AC-6 and AC-8.

Read: the spec (AC-6, AC-8 and Live procedure results) and `docs/setup.md` (Pending live procedures).

Lessons:

- Two PRs that both add a row to the AGENTS.md Architecture map conflict on the whole table, because Prettier realigns every row when a longer path joins. Resolve by taking main's table and adding the row back.
- AC-6: record the result in the spec, the `docs/setup.md` row and the spec index status.
- Slice 3: GitHub's REST schema requires `max_entries_to_merge` in a `merge_queue` rule, and the spec's list left it out. The file and the spec now have `5`.
- The merge queue was already on when slice 3 was built, inside the `main` ruleset, though the docs said it was off. Read the live rules (`gh api repos/{owner}/{repo}/rules/branches/main`) before writing that a setting is on or off.
- With the queue on, conflict-autofix needs the queue's bot in `allowed_bots` (`docs/specs/conflict-autofix.md`).
- Slice 2 should-fix item left open: refs passed twice (or as both `origin/pr/<n>` and `refs/remotes/origin/pr/<n>`) are not de-duplicated.
- Slice 4: GitHub rejects `queue: max` together with `cancel-in-progress: true`. A run on a PR waits for the runs before it, so its check can stay pending for a few minutes when many PRs change at once.
