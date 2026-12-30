---
spec: docs/specs/retro-collect-week.md
---

# retro-collect-week: handoff

## Plan

Reviewed 2026-12-30 by the main session. Each slice ports the template's merged version (`sam-bush-projects/ai-bootstrap`), read against this repo's files. Tests are in `packages/harness/test/`, each in a `describe("retro-collect-week")`.

- **Slice 1** (AC-1 to AC-3, template #140): `--until` in `scripts/retro-collect.mjs`, the calendar week in `retro.yml`, step 1 of the `retro` skill, and the docs that said "7 days". Script, workflow and tests are the template's, unchanged. The spec landed first in its own PR (#89), because slice 1 also changes `docs/specs/learning-loop.md` and a PR may touch one spec.
- **Slice 2** (AC-4, AC-5): `reviewRounds()` in the same script, its fixture and tests. Port it once the template's slice 2 is merged. It also adds AC-5's row under Pending live procedures in `docs/setup.md`, with this repo's own numbers from the spec.
- Both slices change `scripts/**`, so both need /security-review before the push.

## Slices

| #   | State       | Branch                         | PR  |
| --- | ----------- | ------------------------------ | --- |
| 1   | in review   | `claude/project-thread-89ow4a` |     |
| 2   | not started |                                |     |

## Next session

Start line: `Build slice 2 of docs/specs/retro-collect-week.md`, in a new session from latest main, once the template's slice 2 is merged.

Now: branch `claude/project-thread-89ow4a`; nothing uncommitted once the slice 1 PR is open; last `pnpm check` passed; next action: port the template's slice 2 once it is merged (mark slice 1 merged first). Slice 2 is the last: after its merge, run AC-5, record it in the spec and `docs/setup.md`, set the spec to `implemented` there and in the index, move any lessons out of this file, then delete it.

Read: the spec, this file, the template's slice 2 PR, `reviewRounds()` in `scripts/retro-collect.mjs`.

Lessons:

- `fetchData()` has no offline test, because the tests use `--input`. A run where `gh` is signed in covers it. A busy week takes a few minutes.
