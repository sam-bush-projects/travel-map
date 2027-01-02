---
status: approved # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
evidence-date: 2027-01-01
---

# light-route: small, low-risk slices are built by one session and one reviewer

## Problem

Every slice goes through the same five agents, whether it changes 40 lines or 400. In the template's pilot (`sam-bush-projects/ai-bootstrap`), the harness cost about 3.3 times as much as no harness and took about 5 times as long, with no difference in the hidden tests. Those tasks were too easy to judge the harness on harder work, so this spec makes only small, low-risk slices cheaper and leaves the full route alone.

## Scope

**In:**

- A light route in `implement-spec`: the main session writes the tests and the code itself, then the `reviewer` checks it.
- A `Route` column in a spec's Slices table, so the human approves the route with the spec.
- `pnpm slice:size --light`, which checks that the finished change still qualifies.

**Out:** (each item says where it goes instead)

- Building without an approved spec → not changed (see Open questions).
- Bugs whose cause is unknown → the bug-fixing skill, a separate draft. Once the cause is known and a spec has the fix as a slice, that slice can be light. If that draft lets some fixes skip the spec, it also says how they are built.
- Running the app before the PR → the running-app check, a separate draft. The light route keeps that step, before the review.
- Comparing the light route's cost and quality with the full route → the template, which has the eval. This repo has none.
- Changing the full route, for example dropping an agent from it → not planned. It needs an eval with harder tasks.

## Behaviour

### Which slices are light

`write-spec` proposes the route and the human approves it with the spec. A `Route` cell says `light` or `full`. An empty cell, or a table without the column, means `full`, so older specs don't change.

A slice may be light only when all of these hold:

1. Its estimate is at most the new limit `Core lines per slice, light route` (200).
2. It changes no path in `.github/security-paths.txt`. That covers sign-in, API routes, deploy files, workflows, hooks, scripts and package files, so also new dependencies.
3. It has no database migration, and changes no shared rule about money, permissions or state.
4. It does not weaken a guardrail.
5. If it fixes a bug, the cause is known.

`pnpm check` checks the first. `pnpm slice:size --light` checks the size and the second on the finished change. The `reviewer` checks the rest.

### What changes

| Step                    | Full route    | Light route                                   |
| ----------------------- | ------------- | --------------------------------------------- |
| Approved spec           | yes           | yes                                           |
| Plan                    | `planner`     | none; the spec is the plan                    |
| Failing tests first     | `test-writer` | the main session                              |
| Code                    | `implementer` | the main session                              |
| Cleanup                 | `refactorer`  | none                                          |
| Review before the push  | `reviewer`    | `reviewer`, with the same inputs and 2 rounds |
| Hooks, `pnpm check`, CI | yes           | yes                                           |
| Handoff file            | yes           | yes, without a plan                           |

### Building a light slice

1. Do step 1 of `implement-spec` as now: approved spec, fresh main, nobody else building the slice.
2. Make any edit under `docs/specs/` the slice needs, because step 5 protects that folder. Write the failing `AC-n:` tests and confirm each fails for the right reason.
3. Run `pnpm refactor:check --start` and keep the hash.
4. Write the code and docs until `pnpm check` passes.
5. Run `pnpm refactor:check <tree>`. It exits 1 if a test, fixture, spec or package file changed after step 3. A test that was wrong may be corrected: say which and why under the PR's Risks, then go back to step 3.
6. Run `pnpm slice:size --light`.
7. Go on with `implement-spec` from step 9: the handoff, the `reviewer`, the diff, `open-pr`. The main session fixes blocking findings itself.

Run step 6 again after the last edit before the commit. Handoff lines count, as they do today.

A handoff is always written or updated, as now, because it says which slices are built and who closes the spec. With no plan yet, its Plan section says `No plan yet`, and the first `full` slice runs the `planner` and fills it in.

### When a slice turns out not to be light

If step 6 exits 1, or the session or the `reviewer` finds that a condition no longer holds, the slice goes on with the full route:

- with no code written yet, from the `planner`;
- otherwise from the `refactorer`, then the `reviewer`.

First the session sets the slice's `Route` cell to `full`, so that the `reviewer` judges it as a full slice. That needs no approval, because it is the stricter route. The review rounds are counted for the slice as a whole and don't start again.

It never goes the other way: a `full` slice is not switched to `light` without the human.

### `pnpm slice:size --light`

The normal line, plus:

- ` — light route ok`, exit 0, when nothing below applies;
- ` — over light limit <n>`, exit 1;
- ` — sensitive: <paths>`, exit 1.

When both reasons apply, it prints both. What exits 1 today, such as a second spec, still does, without ` — light route ok`.

It reads the sensitive paths from the branch, from its merge base and from its merge base with `origin/main`, as `pnpm review:verdicts` does, so a branch can't remove a path to pass. Without `--light` nothing changes.

### In the PR

One line under Commands run: `Route: light`, `Route: full`, or `Route: light, then full: <reason>`.

## Acceptance criteria

Test file for all but AC-7: `packages/harness/test/light-route.test.ts`.

- **AC-1:** Given a spec's Slices table, when `checkSpecSlices()` runs, then no `Route` column, an empty cell, `full`, and `light` with an estimate of 200 pass. `light` with 201 gives an error naming the spec, the slice and the limit, and any other value gives an error naming the value. — `light-route.test.ts`
- **AC-2:** Given a temp repo, when `pnpm slice:size --light` runs, then a change of 200 core lines with no sensitive path exits 0 with ` — light route ok`; 201 lines exit 1 with ` — over light limit 200`; a changed or untracked sensitive file exits 1 and is named, also when the branch removed its path from the list. A change that is both too big and sensitive prints both reasons, and one that touches two specs exits 1 without ` — light route ok`. A missing limit or list exits 2. Without `--light`, the output and exit codes are as before. — `light-route.test.ts`
- **AC-3:** Given `implement-spec`, when the test reads it, then a slice marked `light` has the seven steps above in order, runs no agent but the `reviewer`, which gets only the spec path and the base ref, and keeps the limit of 2 review rounds. It runs `pnpm slice:size --light` again after the last edit before the commit. It always writes or updates the handoff, and a later `full` slice whose handoff says `No plan yet` runs the `planner`. A slice with no mark still runs the five agents in order. — `light-route.test.ts`
- **AC-4:** Given `implement-spec`, then a light slice that stops qualifying goes on with the full route, from the `planner` with no code and from the `refactorer` otherwise. Its `Route` cell is set to `full` first, and the review rounds don't start again. A `full` slice never becomes `light` without the human. — `light-route.test.ts`
- **AC-5:** Given `docs/specs/README.md`, `docs/specs/_template.md` and `write-spec`, then the first has the five conditions, the template's Slices table has the `Route` column, and `write-spec` proposes a route for each slice and shows it when it asks for approval. `AGENTS.md` names the light route in Subagents and stays within its size limit. — `light-route.test.ts`
- **AC-6:** Given `open-pr`, the PR template and the `reviewer`, then the first two have the `Route:` line under Commands run, and the `reviewer` reports as blocking a light slice that breaks one of the five conditions. — `light-route.test.ts`
- **AC-7 (live procedure):** Given the first light slice built after both slices merge, when `gh api repos/{owner}/{repo}/pulls/<n> --jq .body | grep 'Route:'` and `grep -o '"subagent_type":"[a-z-]*"' <session transcript>.jsonl | sort | uniq -c` run, then the first shows `Route: light` and the second lists only `reviewer`. Record the review rounds, and the minutes from the first time in the transcript (`grep -om1 '"timestamp":"[^"]*"' <session transcript>.jsonl`) to the PR's `created_at` (`gh api repos/{owner}/{repo}/pulls/<n> --jq .created_at`). — results recorded below after merge.

## Slices

| #   | ACs                    | What ships                                                                                        | Est. core lines |
| --- | ---------------------- | ------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4 | Walking skeleton: a slice marked `light` by hand is checked and built on the light route.         | 340             |
| 2   | AC-5, AC-6, AC-7       | New specs propose the route, and the reviewer and the PR show whether the slice really was light. | 180             |

Both slices take the full route: slice 1 changes `scripts/`, and slice 2 changes what the reviewer blocks.

## Open questions

The numbers below are the template's; this repo was not counted. How the merged changes were counted, on 2027-01-01: every `feat`, `fix`, `refactor` and `perf` commit on `main` of `ai-bootstrap`, `job-alerts` and `anime-notify`, 157 in total, by core lines (the rule in `scripts/core-lines.mjs`) and by each repo's own list of sensitive paths. At 200 lines, 54 were small enough, and 24 of those touched no sensitive path.

- **Which steps does the light route skip?** → default: A.

  | Option                                                                       | Basis              | Evidence                                                                                                                                                                                                                         | Source                                            |
  | ---------------------------------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
  | **A. Everything but the `reviewer`, the hooks and the checks (recommended)** | practice, judgment | Claude Code's guide says handing the same task to a subagent doesn't make the answer better, but a fresh reviewer helps. The risk: the session that writes the code also writes its tests, and only the reviewer can catch that. | https://code.claude.com/docs/en/best-practices.md |
  | B. Only the `planner` and the `refactorer`                                   | judgment           | Keeps the tests and the code apart, but saves less: two building agents still start fresh.                                                                                                                                       |                                                   |
  | C. The `reviewer` too                                                        | judgment           | Cheapest. But nobody independent reads the change, and the `review-gate` hook would need a way around it.                                                                                                                        |                                                   |

- **May a slice that touches a sensitive path be light?** → default: A.

  | Option                                      | Basis          | Evidence                                                                                                                                            | Source                                                                                                |
  | ------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
  | **A. No (recommended)**                     | data, judgment | 24 of 157 merged changes (15%) would have qualified. A mistake in sign-in, a hook or a workflow costs more than the agents do.                      | `git log origin/main --first-parent -w --numstat` in each repo, with its `.github/security-paths.txt` |
  | B. Yes, because /security-review still runs | data, judgment | 54 of 157 (34%) would have qualified, so it saves on twice as many changes. But /security-review looks for security holes, not for wrong behaviour. | `git log origin/main --first-parent -w --numstat` in each repo                                        |

- **How big may a light slice be?** → default: A.

  | Option                              | Basis          | Evidence                                                                                                                                                                               | Source                                                                                                                                                                                                                      |
  | ----------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | **A. 200 core lines (recommended)** | data, judgment | Half the normal target, tests included. 24 of 157 would have qualified.                                                                                                                | `git log origin/main --first-parent -w --numstat` in each repo, with its `.github/security-paths.txt`                                                                                                                       |
  | B. 100 core lines                   | data, judgment | 18 of 157. Safer, but all five pilot slices grew past their estimate (40 to 117, 100 to 130, 280 to 405, 150 to 187 and 180 to 320), so more light slices would end on the full route. | `git log origin/main --first-parent -w --numstat` in each repo, with its `.github/security-paths.txt`; for the estimates, `scripts/harness-eval-tasks.json` in `ai-bootstrap`, with the Slices tables and PRs in job-alerts |

- **Does a light slice still need an approved spec?** → default: A.

  | Option                               | Basis    | Evidence                                                                                                                                                          | Source |
  | ------------------------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
  | **A. Yes (recommended)**             | judgment | The reviewer checks the change against the spec, and the spec is the only thing the human approves. The pilot measured the build, not the cost of writing a spec. |        |
  | B. No, the human's request is enough | judgment | Faster for tiny changes. But the reviewer would have only the request to check against, and the human would no longer see the change before it is built.          |        |

## Decisions

Product-owner decisions, dated.

- 2027-01-01, in the template (PR 164): the maintainer approved the spec with every default: a light slice skips everything but the `reviewer`, the hooks and the checks; it touches no sensitive path; it is at most 200 core lines; and it still needs an approved spec.
- 2027-01-01, in the template: the maintainer approved four additions from the review: a slice that stops being light is marked `full` first; the handoff is always written; `pnpm slice:size --light` runs again before the commit; and it never hides another failure. Slice 1's PR may touch four specs, for the dated notes.
- 2027-01-02 (written down by the main session): ported from the template. The behaviour and the criteria are word for word the template's. Only the Problem, Scope, the notes on where numbers come from, Dependencies and the result of AC-7 are this repo's own.
- 2027-01-02: Sam approved the spec for this repo with the same limits as the template (decision card in the project chat, one answer for nine repos). The approval also covers the dated notes that slice 1 adds to older specs, so slice 1's PR may touch four specs.

## Dependencies

- `subagents`, `refactor-step`, `skills`, `slice-sizing` and `review-verdicts` (all merged). The first three get a dated note that points here, in slice 1. So that PR touches four specs, and `pnpm slice:size` exits 1 for it, as expected.
- The pilot: `docs/evals/2027-01-01-pilot.md` in `sam-bush-projects/ai-bootstrap`.
- `AGENTS.md` is exactly at its size limit, so slices 1 and 2 shorten other text to make room.
- No human setup steps.

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.
