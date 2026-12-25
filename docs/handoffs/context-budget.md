---
spec: docs/specs/context-budget.md
---

# context-budget: handoff

## Plan

Approved 2026-12-17 by Sam, with every question at its recommended default.

All automated criteria are tested in `packages/harness/test/context-budget.test.ts`, `describe("context-budget")`. The checker is `checkContextBudget(root)` in `packages/harness/src/context-budget.ts`. It reads the `AGENTS.md size` Limits row with `readLimit` from `scripts/core-lines.mjs` (reused, not copied). It runs in `pnpm check` through the harness Vitest run (real-repo assertions); `scripts/check.mjs` does not change.

| AC   | Asserts                                                                                                                                                                                              |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | Temp root over a cap of 100: exact `context-budget: AGENTS.md is <n> bytes, cap 100 (AGENTS.md Limits)` (n in UTF-8 bytes); no row: the missing-row error; under the cap: none; the real repo: none. |
| AC-2 | `Read AGENTS.md` in a skill and ``Read `AGENTS.md` `` in an agent: one error each, naming path and line. `AGENTS.md (in context): …` and package `AGENTS.md` reads pass. The real repo: none.        |
| AC-3 | Every `.claude/rules/*.md` has a non-empty `paths:` list whose globs match tracked files (`git ls-files`, `cleanEnv()`); bad fixtures fail; each moved section names its rule file.                  |
| AC-4 | Sessions names PR open, compaction and half the window; settings and Limits have no auto-compact value (changed 2026-12-23, slice 3).                                                                |
| AC-5 | Live procedure after slice 3 merges; a row in `docs/setup.md`.                                                                                                                                       |
| AC-6 | The `AGENTS.md size` row is at most 18000, `AGENTS.md` has fewer than 200 lines, and the check passes (changed 2026-12-23).                                                                          |

Slices:

- **1 (AC-1, AC-2):** test file; checker (size cap; skill and agent lines matching `/\bread\s+`?AGENTS\.md\b/i`without`(in context)`); rewrite `planner.md`lines that read`AGENTS.md`and the Read first bullets of`add-package`, `implement-spec`, `open-pr`, `retro`, `write-spec` to `` `AGENTS.md`(in context): … ``; Limits row`AGENTS.md size`=`33000`(a plain integer:`readLimit`uses`parseInt`); `packages/harness/AGENTS.md` rows.
- **2 (AC-4):** test; a guardrails bad fixture with a numeric env value; `envProblems()` in `guardrails.ts`; settings `env`; Sessions bullet merged with the "summarized mid-slice" bullet; Limits row.
- **3 (AC-3, AC-5):** rule-file checks (`paths:` via `parseFrontmatter`, a small glob matcher, `git ls-files`); `.claude/rules/hooks.md` and `guardrails.md`; re-point pre-push-review AC-9, merge-main-before-push AC-4 and guardrails AC-8 tests (listed under Risks); cap 24000; `docs/setup.md` row for AC-5.
- **4 (AC-6):** `.claude/rules/pr.md` (pull request detail); the GitHub MCP token steps move to `docs/setup.md`, which also keeps the only copy of the ruleset command; the Architecture map becomes a bullet list; cap 18000 and under 200 lines. Re-pointed tests, same criteria:
  - pr-loop AC-7: the Pull requests section keeps the template path, "in session", "every check has finished" and a pointer to `.claude/rules/pr.md`; the other texts are in the section or `pr.md`; the ruleset command is in `docs/setup.md`.
  - conflict-autofix AC-4: the workflow bullet is in `pr.md`; the Architecture map section names both paths.
  - cross-pr-conflicts AC-3: the Architecture map section names the script. AC-7: the merge queue ruleset line is in `pr.md`.
  - template-sync AC-7 and session-per-slice AC-3: the Architecture map section names the paths.
  - mcp AC-5: the `read -rs` command is in `docs/setup.md`, which the Connected tools section names; the rest stays in the section.

Answers (defaults):

1. The checker matches only the spec's literal forms (`Read AGENTS.md`, ``Read `AGENTS.md` ``); Read first bullets are rewritten by hand.
2. Slice 2's `checkGuardrails()` case for the compaction override was removed in slice 3 (spec, Decisions, 2026-12-23).
3. Slice 3: the git-in-sandbox rules (no-track branch, push without `-u`, no `commit -a`, stash recovery) stay in `AGENTS.md` as a short list; only known gaps, launcher internals, unlock and cloud notes move.
4. If slice 2 runs past 33000 bytes, tighten the Sessions wording; don't raise the cap.

Risks: slice 2 has little headroom (about 450 bytes after slice 1); slices 3 and 4 edit other specs' tests (covered by the approval, listed under Risks); verify Claude Code's `.claude/rules` `paths:` frontmatter and settings `env` before slices 2 and 3.

## Slices

| #   | State  | Branch                       | PR  |
| --- | ------ | ---------------------------- | --- |
| 1   | merged | claude/project-thread-kch3dx | #61 |
| 2   | merged | claude/project-thread-6jzyqi | #70 |
| 3   | merged | claude/project-thread-55su6v | #74 |
| 4   | merged | claude/project-thread-i0pzcz | #86 |

## Next session

Start line: none. Every slice is merged and AC-5 is recorded in the spec, which is `implemented`.

Lessons:

- Final cap: 18,000 bytes and under 200 lines (spec, Decisions, 2026-12-23). `AGENTS.md` landed at about 17,200 bytes and 197 lines, so a new rule that needs a line has to replace one, or go in a rule file.
- `commit-conventions` AC-4 (not built) wants the `follow-up` match described in the `AGENTS.md` Learning loop section, which is now one paragraph. About 600 bytes are free, so add a clause there.
- Sam doesn't want early compaction (2026-12-23). Slice 3 removed `autoCompactWindow`, `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` and their Limits row. Keep sessions short with handoffs instead.
- A rule file fails the check unless its `paths:` globs match tracked files and `AGENTS.md` names it, so `git add` a new rule file before `pnpm check` if a glob covers it.
- `paths:` rules load when Claude reads, writes or edits a matching file, or views one with `cat` or `head`; not after `sed -i` (Claude Code docs, 2026-12-23). `/context` doesn't list them; an `InstructionsLoaded` hook does (AC-5).
- The checker's `*.md` matches only at the root, and it rejects a leading `/`; Claude Code is looser on both.
- Every new Limits row needs a `LIMIT_PATTERNS` entry in `packages/harness/test/guardrails.test.ts`, and its value in its Set in file.
- Prettier pads table cells to the widest cell, so one long cell costs bytes on every row.
