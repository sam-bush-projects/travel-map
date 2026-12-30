---
status: approved # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
---

# session-per-slice: one agent session per slice, with a handoff file in the repo

## Problem

`implement-spec` builds every slice of a spec in one session (step 4 loops over the slices), and `open-pr` keeps that session open to watch CI. So one session carries the plan, several slices, review rounds and CI polling, and its context fills with work that is already merged. On 2026-12-17 the maintainer found sessions in this project that had carried many slices and ports in a row. The approved plan lives only in that session's scratchpad, so a new session can't pick up where the old one stopped. The maintainer, and every project that copies the template, needs short sessions: one per slice or task, ending at a handoff file that the next session starts from.

## Scope

**In:**

- **Handoff files:** `docs/handoffs/<slug>.md`, one per spec that is being built, from `docs/handoffs/_template.md`. It holds the approved plan, a slice status table and what the next session needs. It replaces the scratchpad copy of the plan.
- **A handoff check** in `pnpm check`: `checkHandoffs()` in `packages/harness/src/handoffs.ts`.
- **`implement-spec`:** builds exactly one slice per session. It reads the handoff to find the slice, reuses the plan approved in the first session, writes the handoff and ends.
- **`open-pr`:** updates the handoff before the commit, ends the session after hand-over, and keeps CI watching out of the building session.
- **`AGENTS.md`:** a `## Sessions` section with the rules, and the new paths in the Architecture map.
- **The bootstrap prompt** (`docs/harness-bootstrap-prompt.md`): rule 8 and the Layer 6 lessons teach it; the version goes up by one.

**Out:** (each item says where it goes instead)

- A hook that stops a session from starting a second slice → not now. A session can't tell its own slice count reliably; the skill rule and the live procedure come first. See Open questions.
- Measuring session length or context use in `retro-collect` → not possible from git and PR data; the retro asks the human instead.
- Porting to job-alerts and Portfolio → each picks it up in its own sync spec, later.
- Stacked slices (slice 2 built on an unmerged slice 1 branch) → still allowed by `implement-spec`; the handoff names the base branch.

## Behaviour

**Handoff file.** `docs/handoffs/<slug>.md` has:

- frontmatter `spec: docs/specs/<slug>.md`, and a `# <slug>: handoff` title;
- `## Plan`: `Approved YYYY-MM-DD by <human>.`, then the planner's plan with the AC → test map and the human's answers;
- `## Slices`: a table with columns `#`, `State`, `Branch`, `PR`, one row per slice of the spec, for example `| 1 | in review | claude/<branch> | |`;
- `## Next session`: the exact start line (for example `Build slice 2 of docs/specs/<slug>.md`, in a new session from latest main), what to read, and what this session learned that the next one needs.

- States: `not started`, `in progress`, `in review`, `merged`. At most one row is `in progress`. A row that is `in review` or `merged` names its branch.
- The `#` column holds exactly the slice numbers of the spec's Slices table.
- `_template.md` is the template and is not checked as a handoff.
- A handoff lives only while its spec is being built. The PR that sets the spec to `implemented` or `superseded` deletes it; git history keeps it.

**`checkHandoffs(root)`** returns one error string per problem, each starting `handoffs: <file>: `, and `[]` when all are fine. It checks: the frontmatter `spec:` names a file that exists; the sections `Plan`, `Slices` and `Next session` exist; and (slice 2) the slice table rules above.

**One session per slice.**

- A session does one task: write a spec, build one slice, fix one CI round, run one retro.
- `implement-spec` in a session with no handoff: runs the planner, gets the plan approved, writes the handoff with every slice `not started`, then builds slice 1. In a session with a handoff: reads it and builds the first slice that is `not started`, with the plan from the file and no new approval. If the slice needs something the plan doesn't cover, it stops and asks.
- After the slice is committed, the session sets the row to `in review` (or `merged`), writes `Next session` with the exact start line, and ends. It tells the human the start line for the next session.
- `open-pr` gives the human the PR link and the CI state at that moment, and ends. It never polls CI in a loop or sleeps waiting for it. A red check is a new task: a fresh session reads the handoff, the PR and the failing log, and does one fix round.
- If a session's context gets summarized mid-slice, it finishes the current step, writes the handoff and ends.
- Subagents still get paths, not pasted content: the plan is read from the handoff file.

## Acceptance criteria

- **AC-1:** Given `docs/handoffs/_template.md` and a handoff for this spec, when `checkHandoffs()` runs on the repo, then it returns `[]`. Given a fake root with a handoff whose `spec:` names a missing file, or that lacks the `Next session` section, then it returns one `handoffs: <file>: …` error each, naming the problem. — `packages/harness/test/session-per-slice.test.ts`
- **AC-2:** Given `.claude/skills/implement-spec/SKILL.md`, when the test reads its Steps, then they read the plan from `docs/handoffs/<slug>.md` when it exists (no new approval), build one slice, set its handoff row and `Next session`, and end the session; and its Never section forbids starting a second slice in the same session. — `session-per-slice.test.ts`
- **AC-3:** Given `AGENTS.md`, when the test reads it, then it has a `## Sessions` section that says one session per task or slice, ends at a handoff, no CI polling in a building session, and the summarized-context rule; and the Architecture map has a `docs/handoffs/` row. — `session-per-slice.test.ts`
- **AC-4:** Given a fake root with handoffs whose slice numbers differ from the spec's Slices table, whose state is not one of the four, with two `in progress` rows, or with an `in review` row and no branch, when `checkHandoffs()` runs, then it returns one error for each. — `session-per-slice.test.ts`
- **AC-5:** Given `.claude/skills/open-pr/SKILL.md`, when the test reads it, then a step before the commit updates the handoff row and branch, the hand-over step ends the session with the PR link and the current CI state, no step watches CI in a loop, its Never section forbids polling or sleeping on CI, and a red check is described as a new session's task that reads the handoff. — `session-per-slice.test.ts`
- **AC-6:** Given `docs/harness-bootstrap-prompt.md`, when the test reads it, then rule 8 under `## 0. How to work` names one session per slice and the handoff file, the Layer 6 lessons name ending the session after the PR, and the version line is one higher than on `main` before this slice. — `session-per-slice.test.ts`
- **AC-7 (live procedure):** After slice 3 merges, the maintainer builds the next spec with two or more slices. Each slice runs in its own new session, started with only the handoff's start line. Expected: the second session builds its slice without the human re-explaining the plan, and no session builds two slices or polls CI. Results recorded below.

## Slices

| #   | ACs              | What ships                                                                                                                                                                      | Est. core lines |
| --- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3 | Walking skeleton: the handoff template and basic check, this spec's own handoff, `implement-spec` one slice per session, `AGENTS.md` Sessions. Includes this spec (~130 lines). | 350             |
| 2   | AC-4, AC-5       | Slice table rules in the check, and `open-pr` ending the session at hand-over with no CI watching.                                                                              | 200             |
| 3   | AC-6, AC-7       | Teaching: bootstrap prompt rule 8, Layer 6 lessons and version bump; the live procedure.                                                                                        | 60              |

## Open questions

Each has a default answer that applies if nobody answers.

- Where does the handoff live? → default: `docs/handoffs/<slug>.md`, committed with the slice. Options: a separate file (keeps the long plan out of the spec); a `## Progress` section in the spec (one file, but every slice edits an approved spec); the project's shared files outside the repo (lost to a local session, and not in git).
- Who watches CI after hand-over? → default: nobody in the building session. The human, or an event-driven session (a PR subscription in a cloud thread), starts a fresh session per red check. Options: a fresh session per fix round; the building session checks once and ends (the default includes this); keep watching in the same session (today's behaviour).
- Should a hook enforce one slice per session? → default: no, skill rules first; the live procedure and the retro show whether a hook is needed.
- What happens to a handoff when the spec is implemented? → default: it stays, with every row `merged`, as the record of the build. Changed on 2026-12-27: it is deleted (see Decisions).
- Does a fresh session re-approve the plan? → default: no. The plan is approved once and read from the handoff; a slice that needs a change to the plan stops and asks.

## Decisions

Product-owner decisions, dated.

- 2026-12-17: approved by the maintainer with every default: handoffs in `docs/handoffs/<slug>.md`; no CI watching in the building session, a fresh session per red check; no hook yet; the handoff stays after the spec is implemented; the plan is approved once.
- 2026-12-17: the maintainer asked for sessions spun up only for specific tasks, not long-running, with this template's harness updated to match.
- 2026-12-26 (`approval-rules`): "the plan is approved once" now means the main session reviews it once; no human approval is needed. A slice that needs something the plan doesn't cover updates the plan, and stops to ask only if that changes the approved spec or breaks a rule. See `docs/specs/approval-rules.md`.
- 2026-12-27 (`usage-handoff`): Sam chose "Use the updated rules" on a decision card, so a handoff is deleted once its spec is `implemented` or `superseded`; git history keeps it. This replaces "the handoff stays after the spec is implemented" from 2026-12-17. Slice 4 of `docs/specs/usage-handoff.md` adds the check that enforces it. AC-1's test needs this spec's own handoff to exist, so that part of AC-1 and its test must change before this spec becomes `implemented`.
- 2026-12-30: `open-pr` updates the handoff before the review, not only before the commit, because `review-gate` denies a push of content changed after it. Ported from ai-bootstrap PR 149, where Sam agreed to the fix. No criterion changes.

## Dependencies

- vertical-slices (implemented): the Slices table that the handoff mirrors.
- skills (implemented): `implement-spec`, `open-pr` and `skills.test.ts`.
- slice-sizing (approved, PR 46 open) also edits `implement-spec` and the bootstrap prompt version. Whichever merges second merges `main` first (`open-pr` step 7); slice 3 bumps the version from whatever `main` has then.

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.
