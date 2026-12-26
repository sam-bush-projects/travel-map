---
spec: docs/specs/evidence-based-recommendations.md
---

# evidence-based-recommendations: handoff

## Plan

Reviewed 2026-12-26 by the main session. A port of template PRs 115, 116 and 117, one slice each. No `planner` run: the template's plan covers every file. The spec came with the template copy, already approved, and its criteria are unchanged.

All tests are in `packages/harness/test/evidence.test.ts`, under `describe("evidence-based-recommendations")`, and run in `pnpm check`.

- **Slice 1 (AC-1 to AC-4), template PR 115:** `checkSpecEvidence()` and `LEGACY_NO_EVIDENCE` in `packages/harness/src/specs.ts`, `parseTable()` in `packages/harness/src/markdown.ts`, `docs/evidence.md`, the spec template, the spec README and `AGENTS.md`.
- **Slice 2 (AC-5, AC-6), template PR 116:** the `write-spec` and `implement-spec` skills, the `planner` and `reviewer` agents. Keep the exact `- None` under `### Blocking` in `reviewer`: the `review-record` hook reads it. Then take the template's last paragraph of "What `pnpm check` checks" in `docs/evidence.md`, which says what the `reviewer` does.
- **Slice 3 (AC-7), template PR 117:** the `retro` skill, `docs/retros/_template.md` and `docs/retros/README.md`. Set the spec to `implemented`.

Different from the template:

- The exempt list is this repo's own: every spec that fails the check on the day it lands, `replay-prototype` and `refactor-step` included.
- `AGENTS.md` sits at its caps, so each added line replaces one. The Limits row "Review rounds with blocking findings before asking a human" loses "with blocking findings", as in the template. The rule itself stays in Subagents.

## Slices

| #   | State       | Branch                         | PR  |
| --- | ----------- | ------------------------------ | --- |
| 1   | in review   | `claude/project-thread-fynsmu` |     |
| 2   | not started |                                |     |
| 3   | not started |                                |     |

## Next session

Start line: `Build slice 2 of docs/specs/evidence-based-recommendations.md`, in a new session from latest main.

Read: the spec, this plan, `docs/evidence.md`, and template PR 116 through the `port-template` skill (template-sync issue 30).

Lessons:

- `AGENTS.md` has 199 lines, and must stay under 200.
- The template's patches for slices 2 and 3 apply cleanly to the skills, agents and retro files as of 2026-12-26. Check again before you apply them.
