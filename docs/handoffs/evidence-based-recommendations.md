---
spec: docs/specs/evidence-based-recommendations.md
---

# evidence-based-recommendations: handoff

## Plan

Reviewed 2026-12-26 by the main session. A port of template PRs 115, 116 and 117, one slice each. No `planner` run: the template's plan covers every file. The spec came with the template copy, already approved, and its criteria are unchanged.

All tests are in `packages/harness/test/evidence.test.ts`, under `describe("evidence-based-recommendations")`, and run in `pnpm check`.

- **Slice 1 (AC-1 to AC-4), template PR 115:** `checkSpecEvidence()` and `LEGACY_NO_EVIDENCE` in `packages/harness/src/specs.ts`, `parseTable()` in `packages/harness/src/markdown.ts`, `docs/evidence.md`, the spec template, the spec README and `AGENTS.md`. Fixed after the merge by template PR 128: a `None open.` line below plain text, such as the template's guide text, means no open questions.
- **Slice 2 (AC-5, AC-6), template PR 116:** the `write-spec` and `implement-spec` skills, the `planner` and `reviewer` agents. Keep the exact `- None` under `### Blocking` in `reviewer`: the `review-record` hook reads it. Then take the template's last paragraph of "What `pnpm check` checks" in `docs/evidence.md`, which says what the `reviewer` does.
- **Slice 3 (AC-7), template PR 117:** the `retro` skill, `docs/retros/_template.md` and `docs/retros/README.md`. Set the spec to `implemented`.

Different from the template:

- The exempt list is this repo's own: every spec that fails the check on the day it lands, `replay-prototype` and `refactor-step` included.
- `AGENTS.md` sits at its caps, so each added line replaces one. The Limits row "Review rounds with blocking findings before asking a human" loses "with blocking findings", as in the template. The rule itself stays in Subagents.

## Slices

| #   | State  | Branch                         | PR  |
| --- | ------ | ------------------------------ | --- |
| 1   | merged | `claude/project-thread-fynsmu` | #32 |
| 2   | merged | `claude/project-thread-h5ybcz` | #34 |
| 3   | merged | `claude/project-thread-xsm49e` | #36 |

## Next session

Start line: none. No slice is left, and no live procedure. The spec is `implemented`. The next template change to port is the lowest open `template-sync` issue, with the `port-template` skill.

Read: the spec and `docs/evidence.md`.

Lessons:

- `AGENTS.md` has 199 lines, and must stay under 200.
- The template's skill, agent and test patches for slice 2 applied unchanged. `docs/evidence.md`, `packages/harness/AGENTS.md` and this file needed the edit by hand. Slice 3's patch applied except to this file; `packages/harness/AGENTS.md` and one line of `retro` step 1 were then edited by hand.
- `sectionText()` stops at the headings inside an agent's fenced report format: use `reportFormat()` in `evidence.test.ts`.
- This project's first retro has nothing to compare: `docs/retros/2026-W50.md` came with the template copy and named no measures. It writes "None" and names the first ones.
