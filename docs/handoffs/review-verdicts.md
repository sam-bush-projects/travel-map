---
spec: docs/specs/review-verdicts.md
---

# review-verdicts: handoff

## Plan

Approved 2026-12-25 by Sam, for slice 1. Slices 2 and 3 have no plan yet: run `planner` for the slice and get it approved before building it.

### Order

1. **Spec PR first:** the spec, its index row and `docs/handoffs/review-verdicts.md` with this plan. With them inside the slice, the PR would go over the 600-line cap.
2. **Slice PR**, about 430 to 480 core lines (target 400, cap 600). Reason to keep it whole: the script does nothing until `open-pr` calls it, and the other edits are a few lines each.

### What gets built

- `.github/security-paths.txt`: the six groups from the spec, all active.
- `scripts/security-paths.mjs`: reads the list and matches paths. The only place that knows the matching rules; slice 2 reuses it.
- `scripts/review-verdicts.mjs`, run as `pnpm review:verdicts [--base <ref>]`: the diff from the merge base to `HEAD`, with the patterns of base and branch joined.
- `open-pr` steps 7 and 11: after merging main and before the push, run the command, then /security-review when required. HIGH and MEDIUM findings stop the push; only the human accepts one. After a later fix, it runs again only if a sensitive path changed since the last security-reviewed commit.
- PR template and `open-pr` body: a `Security review:` line.
- `reviewer`: a missing rate limit on a public, email-sending or sign-in route is blocking, and so is a per-IP limit on single IPv6 addresses.
- `add-package`, `README.md`, `AGENTS.md`, `.claude/rules/pr.md`, `packages/harness/AGENTS.md`, `docs/setup.md`: point at the list or the step.

### Tests

All in `packages/harness/test/review-verdicts.test.ts`, written first.

| AC   | Proof                                                                                                                                      |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| AC-1 | Temp git repo: listed path, rename out of a listed path, other files, Markdown and tests                                                   |
| AC-2 | Temp git repo: a removed pattern still counts; missing list, comments only and unknown base exit 2                                         |
| AC-3 | The repo's own list against the spec's sample paths, plus the two added below                                                              |
| AC-4 | Reads the skills, template, reviewer and README                                                                                            |
| AC-5 | Live, after merge: a scratch branch with an unsafe workflow. The agent starts at `open-pr` step 7, so the `reviewer` doesn't stop it first |

### Builder notes

- Node's `matchesGlob` doesn't match names that start with a dot under `**`: `app/api/.well-known/route.ts` misses `**/api/**` (checked on Node 22.24). Handle it in `scripts/security-paths.mjs`.
- `checkSkills()` reads backticked text with a slash as a file path. Write /security-review and origin/HEAD without backticks in `SKILL.md` files.
- Don't renumber `open-pr` steps: tests and docs name 7, 11 and 13.
- A list missing on the base is fine (this slice's own PR); missing or empty on `HEAD` exits 2.

### Not proven until AC-5

That an agent can start /security-review itself, in a local session and in a project thread.

## Slices

| #   | State       | Branch                                 | PR  |
| --- | ----------- | -------------------------------------- | --- |
| 1   | in review   | `claude/project-thread-ipi2rh-slice-1` |     |
| 2   | not started |                                        |     |
| 3   | not started |                                        |     |

## Next session

Start line: `Build slice 2 of docs/specs/review-verdicts.md`, in a new session from latest main, after slice 1 has merged.

Read: the spec, `scripts/review-verdicts.mjs`, `scripts/security-paths.mjs`, `scripts/pr-queue.mjs` and `packages/harness/test/pr-queue.test.ts`. Slice 2 has no approved plan: run `planner` first.

Lessons:

- `AGENTS.md` has 199 lines and a test allows fewer than 200: the next added line needs one removed.
- `open-pr` step 8 and the PR template still show the old free-text example for `Reviewer (in session):`. Slice 2 changes it to `pass, round <n> of 2`, because its check accepts only the fixed words.
- After a re-check with `--base` says "not needed", the PR line keeps its earlier verdict. Slice 2's check uses the whole branch, so it must accept that.
- An agent in a project thread can start /security-review itself (seen while building slice 1, Claude Code 2.1.358).
- AC-5 of slice 1 runs after merge: `docs/setup.md`, Pending live procedures.
