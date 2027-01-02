---
status: implemented
phase: harness
packages: [root, harness]
---

# subagents: planner, test-writer, implementer, reviewer

Covers harness Layer 5.

## Problem

One agent session plans, writes tests, implements and judges its own work. It grades its own homework: it knows what it meant, so it misses what it actually did. Splitting the work gives each step a narrow job, and a reviewer that never sees the author's reasoning catches more.

## Scope

**In:**

- Four Claude Code subagents in `.claude/agents/`: `planner`, `test-writer`, `implementer`, `reviewer`.
- Rules for the main session in the `AGENTS.md` Subagents section: the order, the hand-offs, the review-round cap, what to do at `maxTurns`, and verifying reports.
- Each agent's `maxTurns` in the `AGENTS.md` Limits table.
- A harness test that parses every agent file and checks its frontmatter, tools, read-only status, turn cap and sections.

**Out:**

- Hard enforcement that `test-writer` edits only test files and `implementer` never edits them → hooks (Layer 7). Here it is an instruction plus a reviewer check.
- Restricting the `reviewer`'s Bash to read-only commands → guardrails (Layer 10) permission rules. Here it is an instruction.
- The CI reviewer that loads `reviewer.md` → pr-loop (Layer 9).
- Skills that drive the workflow (`write-spec`, `open-pr`) → skills (Layer 6).

## Behaviour

| Agent         | Tools                               | `maxTurns` | Job                                                                                                                                                                                                                          |
| ------------- | ----------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `planner`     | Read, Grep, Glob                    | 30         | Gets an approved spec path. Returns a plan: files to touch, order, risks and an **AC → test map**. A human approves the plan in this phase.                                                                                  |
| `test-writer` | Read, Grep, Glob, Edit, Write, Bash | 40         | Gets the spec and the approved plan. Writes failing `AC-n:` tests and fixtures, runs them and shows that they fail for the right reason.                                                                                     |
| `implementer` | Read, Grep, Glob, Edit, Write, Bash | 60         | Gets the spec, plan and failing tests. Changes source until `pnpm check` passes. Never edits tests, fixtures or acceptance criteria. Stops and reports a test it believes is wrong.                                          |
| `reviewer`    | Read, Grep, Glob, Bash              | 30         | Gets **only** the spec path and the base ref. Reads the diff itself (`git diff <base>...HEAD`). Reports blocking, should-fix and nit findings, plus an AC → proving-test table with `MISSING` where a criterion has no test. |

- Each agent file has frontmatter `name` (same as the file name), `description`, `tools`, `model` and `maxTurns`.
- Each body has the sections **Inputs**, **Steps**, **Never**, **Stop and report if** and **Report format**.
- No agent has the `Agent` or `Task` tool: subagents never start subagents.

**Main-session rules** (in `AGENTS.md`):

1. Run the agents in order: planner → (human approves plan) → test-writer → implementer → reviewer.
2. Send blocking findings back to the implementer, or to the test-writer for test gaps.
3. After **2 review rounds** that still have blocking findings, stop and ask a human.
4. When an agent hits `maxTurns`, its output is partial: report it and ask before going on.
5. A report is a claim, not proof: run `pnpm check` and read the diff yourself.

## Acceptance criteria

- **AC-1:** Given `.claude/agents/`, when parsed, then exactly `planner.md`, `test-writer.md`, `implementer.md` and `reviewer.md` exist, and each has frontmatter `name` equal to its file name, plus a non-empty `description`, `tools`, `model` and `maxTurns`. — `packages/harness/test/agents.test.ts`
- **AC-2:** Given `planner` and `reviewer`, when their tools are read, then neither has `Edit`, `Write`, `MultiEdit` or `NotebookEdit`, and `planner` has no `Bash`. — same file
- **AC-3:** Given every agent, when its tools are read, then none has `Agent` or `Task`, and every tool is in the table above. — same file
- **AC-4:** Given every agent, then `maxTurns` is an integer from 1 to 100 and equals that agent's row in the `AGENTS.md` Limits table. — same file
- **AC-5:** Given every agent body, then it has the five `##` sections listed in Behaviour. — same file
- **AC-6:** Given the bodies, then the `implementer` Never section forbids editing tests, fixtures and acceptance criteria; the `test-writer` Never section forbids editing source outside tests and fixtures; and the `reviewer` Inputs section says it receives only the spec path and base ref. — same file
- **AC-7:** Given a fake agents directory with a reviewer that has `Edit`, an agent missing a section, and a `maxTurns` that differs from the Limits table, when the checker runs, then it reports all three, each naming its file. — same file
- **AC-8:** Given `AGENTS.md`, then the Subagents section names the four agents in order, and states the 2-round review cap, the `maxTurns` partial-output rule and the verify-yourself rule. — same file
- **AC-9 (live procedure):** After merge, the next harness layer (skills) is built through the four agents. A human records in this spec: the plan was approved, the tests failed before implementation, and the reviewer's findings with the number of rounds.

## Open questions

- Which model does each agent use? → default: `inherit` (the main session's model) for all four. The alternative is a stronger model for planner and reviewer and a cheaper one for test-writer and implementer.
- Does the reviewer get Bash? → default: yes, to run `git diff`, `git log`, `git show` and `pnpm check` itself. It is read-only by instruction until Layer 10's permission rules restrict it. Without Bash it cannot read the diff on its own.
- Turn caps: planner 30, test-writer 40, implementer 60, reviewer 30? → default: yes. Recorded in the Limits table and tuned by retros.
- Does the human approve every plan? → default: yes during the harness phase (autonomy ladder step 1). Revisit at step 2.

## Decisions

- 2026-12-09: Spec approved by the product owner with all four defaults:
  - every agent uses `model: inherit`;
  - the reviewer gets Bash, read-only by instruction until Layer 10;
  - turn caps: planner 30, test-writer 40, implementer 60, reviewer 30;
  - a human approves every plan during the harness phase.
- 2026-12-23 (`model-selection`): "every agent uses `model: inherit`" is replaced by the Agents table in `docs/models.md`.
- 2026-12-26 (`approval-rules`): "a human approves every plan" is replaced. The main session reviews the plan, and asks the human only if the plan has to change the approved spec or break a rule. See `docs/specs/approval-rules.md`.
- 2027-01-02 (`light-route`): a slice marked `light` runs only the `reviewer`; the main session writes its tests and code. The five agents in order hold for every other slice. See `docs/specs/light-route.md`.

## Dependencies

- test-pyramid (merged).

## Verification (2026-12-09, cloud container, Node 22.23.5, pnpm 10.28.0)

| Run                                                     | Result                                                                         |
| ------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `agents.test.ts` before implementation                  | Failed: `src/agents.ts` missing (expected).                                    |
| Reviewer given `Edit`, planner `maxTurns` changed to 31 | AC-2, AC-3, AC-4 and AC-5 failed; all 8 passed again once restored.            |
| `pnpm check`                                            | Passed: packages 0.0 s, format 1.2 s, lint 1.2 s, typecheck 2.3 s, test 1.7 s. |
| `pnpm test:e2e`                                         | 7 harness drills passed in 37 s.                                               |

The agents themselves were not run in this PR. AC-9 runs them for real on the next layer.

## Live procedure results

AC-9 (2026-12-09): passed. Layer 6 (`docs/specs/skills.md`) was built through the four agents:

- `planner` returned a plan with an AC → test map. The product owner approved it.
- `test-writer`'s 8 tests failed before implementation. The main session confirmed it.
- `implementer` made them pass without touching the tests.
- `reviewer`, given only the spec path and base ref, found 0 blocking and 3 should-fix issues in 1 round. The test gaps went back to the `test-writer`.

Details are in the skills spec's Verification section.

Lessons for the first retro:

- an API usage limit can stop an agent mid-run;
- the `reviewer` cannot see untracked files through `git diff`, so the main session must say the change is uncommitted.
