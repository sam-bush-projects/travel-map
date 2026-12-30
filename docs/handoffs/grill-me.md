---
spec: docs/specs/grill-me.md
---

# grill-me: handoff

## Plan

Approved 2026-12-25 by Sam: one PR that also holds the spec and the `docs/specs/skills.md` amendment, so `pnpm slice:size` reports two specs.

- **Tests:** AC-1 in `packages/harness/test/skills.test.ts` (`describe("grill-me")`; the existing "six skills" tests become seven). AC-2 to AC-4 in the new `packages/harness/test/grill-me.test.ts`. AC-5 is live, after merge.
- **Source:** `grill-me` in `SKILL_NAMES` (`packages/harness/src/skills.ts`); `docs/briefs/_template.md` (frontmatter `status: draft`, empty `agreed-date:`; exactly the nine sections, in order); `.claude/skills/grill-me/SKILL.md`; `.claude/skills/write-spec/SKILL.md`, edited inside steps 1, 5 and 8 without renumbering.
- **Docs:** `AGENTS.md` (Skills count and row, `docs/briefs/` on the existing `docs/specs/` map line; under 200 lines and 18,000 bytes), `README.md` path A step 6, `docs/harness-bootstrap-prompt.md` (Layer 6 bullet, version 2.5), `packages/harness/AGENTS.md`, `docs/setup.md` (AC-5 row), the spec index, `docs/specs/skills.md` AC-1 and AC-8 (five to seven skills, with a dated decision).
- **Traps:** `checkSkills()` treats a backticked span with a `/` and no space or `<` as a repo path, so write `/grill-me <idea>`. `checkContextBudget()` rejects "read `AGENTS.md`"; write "`AGENTS.md` (in context)".

### Slice 2

Port of ai-bootstrap PR 152. AC-6, AC-7 and AC-8 are proved in `packages/harness/test/grill-me.test.ts`; AC-9 is live, after merge.

- **Unchanged from the template:** both skills and the tests.
- **Own text:** the counts in the open question's evidence, the `README.md` step number, and the handoff. The version line of `docs/harness-bootstrap-prompt.md` stays at 2.5, because the ports leave the later versions out; only its `grill-me` and `write-spec` bullets change (AC-8).
- **Trap:** the tests match one sentence at a time, so keep each rule in one sentence.

## Slices

| #   | State     | Branch                         | PR  |
| --- | --------- | ------------------------------ | --- |
| 1   | merged    | in the template copy           |     |
| 2   | in review | `claude/project-thread-8d724q` |     |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Record AC-5 and AC-9 of docs/specs/grill-me.md`, in a new session from latest main, after slice 2 merges. No slice is left to build.

Now: branch `claude/project-thread-8d724q`, uncommitted files none, last `pnpm check` passed, next action: after slice 2 merges, mark it merged, run the AC-5 and AC-9 live procedures, record them, set the spec to `implemented` and delete this handoff.

Read: AC-5 and AC-9 in the spec, and their rows in `docs/setup.md`.

Lessons: `packages/harness/test/grill-me.test.ts` checks skill text one sentence at a time, so keep each rule in one sentence.
