---
spec: docs/specs/retro-collect-week.md
---

# retro-collect-week: handoff

## Plan

Reviewed 2026-12-30 by the main session. Each slice ports the template's merged version (`sam-bush-projects/ai-bootstrap`), read against this repo's files. Tests are in `packages/harness/test/`, each in a `describe("retro-collect-week")`.

- **Slice 1** (AC-1 to AC-3, template #140): `--until` in `scripts/retro-collect.mjs`, the calendar week in `retro.yml`, step 1 of the `retro` skill, and the docs that said "7 days". Script, workflow and tests are the template's, unchanged. The spec lands first in its own PR, because slice 1 also changes `docs/specs/learning-loop.md` and a PR may touch one spec.
- **Slice 2** (AC-4, AC-5): `reviewRounds()` in the same script, its fixture and tests. Port it once the template's slice 2 is merged. It also adds AC-5's row under Pending live procedures in `docs/setup.md`, with this repo's own numbers from the spec.
- Both slices change `scripts/**`, so both need /security-review before the push.

## Slices

| #   | State       | Branch                         | PR  |
| --- | ----------- | ------------------------------ | --- |
| 1   | in progress | `claude/project-thread-89ow4a` |     |
| 2   | not started |                                |     |

## Next session

Start line: `Build slice 1 of docs/specs/retro-collect-week.md`, in the thread that opened this spec's PR.

Now: branch `claude/project-thread-89ow4a`; slice 1 is built and reviewed in that thread; last `pnpm check` passed; next action: open slice 1's PR once this one is merged. If that thread is gone, port template #140 again.

Read: the spec, this file, the template's slice 2 PR, `reviewRounds()` in `scripts/retro-collect.mjs`.

Lessons:

- `fetchData()` has no offline test, because the tests use `--input`. A run where `gh` is signed in covers it. A busy week takes a few minutes.
