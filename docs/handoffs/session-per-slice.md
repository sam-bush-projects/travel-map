---
spec: docs/specs/session-per-slice.md
---

# session-per-slice: handoff

## Plan

Approved 2026-12-17 by Sam.

Spec: docs/specs/session-per-slice.md.

- Slice 1 (AC-1, AC-2, AC-3): `packages/harness/src/handoffs.ts` (`checkHandoffs(root)`: `spec:` set and exists, sections Plan, Slices, Next session; errors `handoffs: docs/handoffs/<file>: ...`); `docs/handoffs/_template.md`; this file; `implement-spec` one slice per session; `AGENTS.md` Sessions, map row, Status, Subagents; harness `AGENTS.md`.
- Slice 2 (AC-4, AC-5): `checkHandoffs` slice table rules (`#` set equals the spec's, one of four states, at most one `in progress`, `in review` or `merged` needs a branch); `open-pr` updates the handoff before the commit, hands over the PR link and CI state, then ends, no watch loop; a red check is a fresh session reading the handoff, the PR and the failing log; Never: no polling or sleeping on CI.
- Slice 3 (AC-6, AC-7): bootstrap prompt rule 8, Layer 6 lesson, version +1 from main at build time; `docs/setup.md` row for the AC-7 live procedure.

Answers: error paths are repo-relative; keep the "for each slice" and "next slice" wording (vertical-slices test); slice 3 adds the AC-7 pending row to `docs/setup.md`.

Risks: slice 1 may pass 400 core lines (cap 600) because it includes the spec and this file; PR 46 (slice-sizing) also edited `implement-spec`, so slice 1 merged main before review.

## Slices

| #   | State     | Branch                       | PR  |
| --- | --------- | ---------------------------- | --- |
| 1   | merged    | claude/project-thread-vdgz01 | #52 |
| 2   | merged    | claude/project-thread-h3w49p | #55 |
| 3   | in review | claude/project-thread-bar4kp |     |

## Next session

Every slice is built. No `Build slice` start line is left.

After slice 3 merges: the maintainer runs the AC-7 live procedure (build the next spec with two or more slices, each in a new session from its handoff's start line), records the result in the spec's Live procedure results and in the `docs/setup.md` row, then marks the spec `implemented`. The same PR deletes this handoff, and first changes AC-1 and its test, which need this file to exist (spec, Decisions, 2026-12-27).

Read: the spec (AC-7), this file, `docs/setup.md`.

Lessons:

- A fenced example heading such as `## Slices` inside a spec confuses `tableUnder`; avoid it in specs and fixtures.
- `checkHandoffs` compares slice numbers only when the spec has a Slices table, so the AC-1 fake spec (no table) still passes. Keep that if you touch the check.
- A version bump of the bootstrap prompt breaks any test that pins the old version exactly. Slice 3 relaxed slice-sizing AC-7 to "2.3 or later", as slice-sizing did for vertical-slices AC-11. Pin "or later" in new tests.
