---
status: implemented
phase: harness
packages: [root, harness]
---

# skills: write-spec, implement-spec, add-package, open-pr

Covers harness Layer 6.

## Problem

The same jobs come up again and again: draft a spec, run the agents on it, add a package, open a PR. Each time the agent re-derives the procedure from `AGENTS.md`, and each time it can miss a step. This session already shows it: a commit went out with a stale message from a reused temp file, and agents asked about the next step by re-reading long docs. A skill turns each recurring job into one checked procedure.

## Scope

**In:**

- Four skills in `.claude/skills/<name>/SKILL.md`:
  - `write-spec`: draft a spec from the template and get it approved.
  - `implement-spec`: build an approved spec through the four subagents.
  - `add-package`: add a workspace package that passes `pnpm check` from the start.
  - `open-pr`: commit, push, open a PR, watch CI, and hand the merge to a human.
- The `AGENTS.md` Skills section, listing each skill and when to use it.
- The "CI fix rounds" row of the Limits table, pointing at `open-pr`.
- A harness test that checks every skill's frontmatter and sections, and that the repo files it names exist.

**Out:**

- `retro` skill → learning-loop (Layer 11), together with the collector script and `docs/retros/` it depends on.
- `add-migration` skill → not needed: no database.
- PR body template file and the AI reviewer → pr-loop (Layer 9). Until then, `open-pr` holds the PR body sections itself.
- Enforcing skill rules at the moment of action (for example blocking `gh pr merge`) → hooks (Layer 7).

## Behaviour

Each skill:

- has frontmatter `name` (same as its directory) and a `description` that says when to use it;
- has the sections **Read first**, **Steps**, **Never**, **Stop and report if** and **Report**;
- names repo files in backticks, and every named file exists.

| Skill            | Use when                                                                    | Key steps                                                                                                                                                                                                                                                                                          |
| ---------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `write-spec`     | A human asks for a feature, fix or harness layer that has no approved spec. | Copy `docs/specs/_template.md`, draft it with numbered Given/When/Then criteria and open questions with defaults, add an index row, ask the human to approve with options and a recommended default, then record the decision with the date.                                                       |
| `implement-spec` | A spec is `approved` and the human asks to build it.                        | `planner` → human approves the plan → `test-writer` → `implementer` → `reviewer` given only the spec path and base ref → at most 2 review rounds → run `pnpm check` and read the diff yourself.                                                                                                    |
| `add-package`    | A change needs a new workspace package under `packages/`.                   | `package.json` with `typecheck` and `test` scripts and the `test-utils` dev dependency, `tsconfig.json`, a `vitest.config.ts` that loads the network guard, a package `AGENTS.md`, `pnpm install`, then `pnpm check`.                                                                              |
| `open-pr`        | The human asks to commit, push or open a PR.                                | Branch from `origin/main`, stage named files, commit with the message written in the same command (`git commit -F -`), check the commit's message and files, push, open the PR with the body sections, ask whether to watch it, fix red CI for at most 2 rounds, then hand the merge to the human. |

`open-pr` and `write-spec` tell the agent to give the human the **exact commands** for any step only a human can do, and to list human setup (secrets, labels, settings) under the PR's **Risks**.

## Acceptance criteria

- **AC-1:** Given `.claude/skills/`, when parsed, then exactly the eight skills `write-spec`, `implement-spec`, `add-package`, `open-pr`, `retro`, `port-template`, `grill-me` and `resume` exist (amended 2026-12-11, 2026-12-25 and 2026-12-27, see Decisions), each with a `SKILL.md` whose frontmatter `name` equals its directory and whose `description` contains "Use when". — `packages/harness/test/skills.test.ts`
- **AC-2:** Given every `SKILL.md`, then it has the five `##` sections listed in Behaviour. — same file
- **AC-3:** Given every `SKILL.md`, when each backticked repo path is resolved (a path containing `/` or ending in `.md`, `.ts`, `.json`, `.yml` or `.mjs`, without `<`, `*` or spaces), then the file or directory exists. — same file
- **AC-4:** Given a fake skills directory with a name that differs from its directory, a missing section and a path to a missing file, when the checker runs, then it reports all three, each naming its skill. — same file
- **AC-5:** Given `open-pr`, then its Never section forbids merging, approving, enabling auto-merge, force-pushing and pushing to `main`; its Steps cap CI fix rounds at 2; its Steps commit with `git commit -F -` and check the commit afterwards; and the Limits table's "CI fix rounds" row says 2 and is set in `.claude/skills/open-pr/SKILL.md`. — same file
- **AC-6:** Given `open-pr` and `write-spec`, then each tells the agent to give the human exact commands for human-only steps, and `open-pr` tells it to list human setup under Risks. — same file
- **AC-7:** Given `implement-spec`, then its Steps name `planner`, `test-writer`, `implementer` and `reviewer` in that order, say the reviewer gets only the spec path and base ref, and cap review rounds at 2. — same file
- **AC-8:** Given `AGENTS.md`, then the Skills section names each of the eight skills (amended 2026-12-11, 2026-12-25 and 2026-12-27, see Decisions). — same file
- **AC-9 (live procedure):** This spec is built with `implement-spec`, so its run also records subagents AC-9. The results (plan approved, tests failing before implementation, review findings and rounds) are recorded in both specs.

## Open questions

- Should `retro` come now or with Layer 11? → default: Layer 11. It needs the collector script and `docs/retros/`, which don't exist yet.
- Add `implement-spec` and `add-package`, which go beyond the brief's list? → default: yes. Running the agents and adding a package are this template's most common jobs.
- Should `open-pr` watch the PR without asking? → default: no. It asks the human, as now.
- Until Layer 9, should the PR body sections live inside `open-pr`? → default: yes. Layer 9 moves them to `.github/pull_request_template.md` and points `open-pr` at it.

## Decisions

- 2026-12-09: Spec approved by the product owner with all four defaults:
  - `retro` waits for Layer 11;
  - `implement-spec` and `add-package` are added;
  - `open-pr` asks before watching a PR;
  - the PR body sections live in `open-pr` until Layer 9.
- 2026-12-11: AC-1 and AC-8 amended from four skills to five, adding `retro`, as approved in `docs/specs/learning-loop.md`. AC numbers are unchanged.
- 2026-12-25: AC-1 and AC-8 amended from five skills to seven, adding `port-template` (approved in `docs/specs/template-sync.md`) and `grill-me` (approved in `docs/specs/grill-me.md`). AC numbers are unchanged.
- 2026-12-26 (`approval-rules`): `implement-spec` no longer waits for a human to approve the plan, and an approved spec covers the commit, push and PR of its slices. "`open-pr` asks before watching a PR" was already replaced by `session-per-slice`. See `docs/specs/approval-rules.md`.
- 2026-12-27: AC-1 and AC-8 amended from seven skills to eight, adding `resume` (approved in `docs/specs/usage-handoff.md`). AC numbers are unchanged.
- 2027-01-02 (`light-route`): `implement-spec` has a second route, for slices marked `light`. AC-7 holds for the full route. See `docs/specs/light-route.md`.

## Dependencies

- subagents (merged; AC-9 is recorded by building this spec).

## Verification and AC-9 (2026-12-09, cloud container, Node 22.23.5, pnpm 10.28.0)

This spec was built by following implement-spec's steps by hand (the skill did not exist yet), as the product owner agreed.

| Step                     | Result                                                                                                                                                                                                                                                                                                                |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `planner`                | Plan with an AC → test map and 7 risks/questions. Product owner approved the plan and the five answers.                                                                                                                                                                                                               |
| `test-writer`            | Wrote `packages/harness/test/skills.test.ts` (AC-1 to AC-8). Main session re-ran it: 8 of 8 failed, because `src/skills.ts`, the skills and the AGENTS.md changes did not exist. Only the test file was added.                                                                                                        |
| `implementer`            | Wrote `src/skills.ts`, the four skills and the doc updates. Main session checked: test file untouched (older timestamp), `pnpm check` passed, read `src/skills.ts` and the open-pr skill.                                                                                                                             |
| `reviewer`, round 1      | Given only the spec path, base ref and "uncommitted". The first run stopped on an API usage limit and was restarted fresh. **0 blocking**, 3 should-fix (AC-9 not recorded; AC-1 "exactly" unproved; AC-6/AC-7 assertions too loose), 5 nits.                                                                         |
| `test-writer`, fix round | Added the extra-directory and missing-`SKILL.md` cases (AC-1); tied "exact commands" to human-only steps and "human setup" to the Risks section (AC-6); one phrase match for AC-7. Each new assertion failed under a deliberate break, which was then reverted. Main session confirmed the skill files are unchanged. |
| Final                    | `pnpm check` passed. 1 review round; no blocking findings, so no second round was needed.                                                                                                                                                                                                                             |

Open nits, left for a later change: `repoPaths` would treat a backticked scoped package name as a path; add-package names its tsconfig and Vitest config only in Read first.

## Merge record

- 2026-12-09: Merged in PR #6 (merge commit `1605072`). CI on `main` passed: https://github.com/sbush92/ai-bootstrap/actions/runs/48315054128
