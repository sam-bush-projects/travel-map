---
status: approved # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
---

# usage-handoff: hand off before a usage limit, pick work up easily, clean up when nothing is left

## Problem

A claude.ai subscription has a rolling 5-hour and a 7-day usage limit. When a session hits one, it stops mid-step: the plan, the slice state and the next action live only in its context, and the next agent has to rebuild them from the diff. The model never sees how close the limit is, so nothing tells it to hand off in time. The maintainer, and every project that copies the template, needs the session to write its handoff before the limit, and a handoff that is never more than one step old if the limit comes anyway. The next agent then needs one command that says what is open and what to do next; when nothing is open, finished handoffs and merged branches should not pile up.

## Scope

**In:**

- A project status line script that saves the session's `rate_limits` (which Claude Code gives only to the status line) to `.claude/usage.json`, git-ignored.
- A `usage-watch` hook that reads that file and, once the 5-hour or 7-day window passes a threshold, tells the model to finish its step, write the handoff and end the session.
- The threshold as an `AGENTS.md` Limits row.
- A rule in `AGENTS.md` Sessions: keep the handoff current after every finished step, and hand off at the usage threshold. It is the rule that holds where the hook does not run (cloud project threads).
- A `Now:` line in the handoff template's Next session: branch, uncommitted files, last `pnpm check` result, the next action.
- A handoff for a task without a spec (a CI fix, a retro): `spec: none`, Next session only.
- `pnpm handoffs`: lists the open handoffs with their next action, and the cleanup that is due.
- A `resume` skill: the pick-up procedure for a session that starts from a handoff or with no task, and the cleanup when nothing is open.
- `checkHandoffs()` fails a handoff whose spec is `implemented` or `superseded`: the PR that finishes the spec deletes it.

**Out:** (each item says where it goes instead)

- Context-window handoffs (compaction, half the window) → context-budget slice 2. This spec adds a fourth trigger to that list.
- Waiting for the window to reset and continuing → Claude Code's own `autoContinueAtUsageLimit` setting, a human's choice.
- New commit rules for the threshold → `AGENTS.md` Boundaries apply as always: an approved spec covers its slices' commits and pushes, other work needs the human's ask. An uncommitted handoff stays in the worktree, where the next local session finds it.
- Cloud project threads → they apply neither the repo's settings nor its status line; the Sessions rule covers them, and a project thread also copies the handoff to the project's shared files (a project instruction, not a repo rule).
- Porting to job-alerts and Portfolio → template-sync, one thread per repo, after each slice merges.
- Deleting remote branches, other people's branches, or anything in the project's shared files → never automatic; `resume` lists local items and a human decides.
- API-key and gateway sessions (`rate_limits.spend_limit`) → not in v1; the hook ignores that window.

## Behaviour

- `.claude/settings.json` sets `statusLine` to `"$CLAUDE_PROJECT_DIR"/.claude/hooks/run.sh statusline`. `statusline.mjs` reads the status line JSON on stdin:
  - with `rate_limits.five_hour` or `rate_limits.seven_day`, it writes `.claude/usage.json`: `{"at": <epoch s>, "five_hour": {"used_percentage": n, "resets_at": t}, "seven_day": {…}}` (a window absent from the input is absent from the file), and prints `<model> · 5h 23% · 7d 41%`;
  - with no `rate_limits`, it leaves the file alone and prints `<model>`;
  - on bad input it prints nothing and exits 0. It never fails the status line.
- `usage-watch.mjs` runs on `UserPromptSubmit` and `PostToolUse` (every tool). It reads `.claude/usage.json` and the `Usage handoff threshold` row from `AGENTS.md` Limits (percent, default 85 if the row is missing). For each window whose `resets_at` is in the future and whose `used_percentage` is at or over the threshold, it prints hook JSON with `additionalContext`:
  `usage-watch: 5-hour limit at 87% (resets 2026-12-17 22:00 UTC). Finish the current step, update the handoff (docs/handoffs/<slug>.md, Now: line), tell the human, and end the session. Commit and push only as AGENTS.md Boundaries allow.`
- It warns once per session per window: it records `session_id` and the window's `resets_at` in `.claude/usage-warned.json` (git-ignored) and stays silent while both match. A new window (new `resets_at`) or a new session warns again.
- In a subagent (the input has `agent_id`) it prints and records nothing: a subagent can't hand off, and would use up the session's one warning.
- No file, an unreadable file, or all windows under the threshold: no output, exit 0. The hook fails open: it is a reminder, not a guard.
- `AGENTS.md` Sessions: "Keep the handoff current: update its `Now:` line after every finished step. Hand off and end at the usage threshold (`usage-watch`), as after a compaction."
- `checkHandoffs()` accepts `spec: none`: it then needs only a Next session section with a `Now:` line, and skips the slice checks.
- `pnpm handoffs` (`scripts/handoffs.mjs`, read-only, Node built-ins) prints, then exits 0:
  - one line per open handoff, sorted by file name: `open: docs/handoffs/<file> · <first slice not merged, with its state, or "no slices"> · Now: <Now line>`;
  - one line per cleanup item: `cleanup: docs/handoffs/<file> (spec <status>)` for a handoff whose spec is `implemented` or `superseded`; `cleanup: branch <name> (merged into origin/main)` for a local branch, other than `main` and the current one, that would change nothing if merged into `origin/main`; `cleanup: worktree <path> (branch <name> merged)` for a worktree under `.claude/worktrees/` on such a branch;
  - `handoffs: nothing to pick up` when no handoff is open, and `handoffs: nothing to clean up` when no item is due.
    It reads git through `git for-each-ref`, `git worktree list --porcelain` and `git merge-tree` (helpers in `scripts/merge-tree.mjs`), never fetches, and on a git error prints `handoffs: <message>` and exits 1.
- `checkHandoffs()` fails a handoff whose spec's `status` is `implemented` or `superseded`: `handoffs: docs/handoffs/<file>: spec is <status>; delete this handoff`.
- The `resume` skill (`.claude/skills/resume/SKILL.md`), used when a session starts from a handoff start line, or with no task named:
  1. Start from latest main and run `pnpm handoffs`.
  2. Open work: take the handoff the human named, or the only open one; with several and none named, ask which. Read it and its spec, switch to the branch it names (or start one from `origin/main`), run `pnpm install` and `pnpm check`, and continue from its `Now:` line. Never re-approve its plan.
  3. Nothing open: do the cleanup items. Delete a stale handoff file in the working tree and ask the human once to commit it (in its own PR). List clean merged worktrees and merged local branches, and ask once before `git worktree remove <path>` and `git branch -d` (never `-D`, never a remote branch).
  4. Report what was picked up, or what was cleaned and what waits for the human.

## Acceptance criteria

- **AC-1:** Given status line JSON with `rate_limits.five_hour` (23.5, resets_at t) and no `seven_day`, when `statusline.mjs` runs in a temp project, then `.claude/usage.json` has `five_hour` with those values and no `seven_day`, and stdout is `<model> · 5h 24%`; with no `rate_limits` the file is not written and stdout is `<model>`; with `not json` stdin it exits 0 with empty stdout. — `packages/harness/test/usage-watch.test.ts`
- **AC-2:** Given `.claude/usage.json` with `five_hour` at 87 (resets in an hour) and a Limits row of 85, when `usage-watch.mjs` runs with a `PostToolUse` input, then stdout is hook JSON whose `additionalContext` starts `usage-watch: 5-hour limit at 87%`; a second run with the same `session_id` prints nothing; a run with another `session_id` warns again; at 84, with `resets_at` in the past, with no file, or with a corrupt file, it prints nothing and exits 0. — `packages/harness/test/usage-watch.test.ts`
- **AC-3:** Given `.claude/settings.json`, `.gitignore` and `AGENTS.md`, when the test reads them, then `statusLine.command` runs `run.sh statusline`, `usage-watch` is registered on `UserPromptSubmit` and on `PostToolUse` with an empty or `*` matcher, `.gitignore` ignores `.claude/usage.json` and `.claude/usage-warned.json`, Limits has a `Usage handoff threshold` row of `85`, and `checkGuardrails()` still passes. — `packages/harness/test/usage-watch.test.ts`
- **AC-4:** Given `AGENTS.md` and `docs/handoffs/_template.md`, when the test reads them, then Sessions says to update the handoff after every finished step and to hand off at the usage threshold, and the template's Next session has a `Now:` line naming branch, uncommitted files, last check and next action. — `packages/harness/test/usage-watch.test.ts`
- **AC-5:** Given a handoff with `spec: none` and a Next session section with a `Now:` line, when `checkHandoffs()` runs, then it returns no errors; with `spec: none` and no `Now:` line it returns `handoffs: docs/handoffs/<file>: spec: none needs a Now: line in Next session`; handoffs with a real spec are checked as before. — `packages/harness/test/handoffs.test.ts`
- **AC-7:** Given a temp repo with handoffs `a.md` (slice 2 `in progress`, `Now: run the AC-3 test`) and `b.md` (`spec: none`, `Now: re-run CI`), when `pnpm handoffs` runs, then stdout has `open: docs/handoffs/a.md · slice 2 in progress · Now: run the AC-3 test` and the `b.md` line, and exit 0; with no handoffs it prints `handoffs: nothing to pick up`. — `packages/harness/test/handoffs-cli.test.ts`
- **AC-8:** Given a temp repo with a handoff whose spec is `implemented`, a local branch squash-merged into `origin/main` (its tip is not in it), a worktree under `.claude/worktrees/` on it, an unmerged branch and a local `main`, when `pnpm handoffs` runs, then it prints the three `cleanup:` lines and none for the unmerged branch, the current branch or `main`; with none due it prints `handoffs: nothing to clean up`; outside a git repo it prints `handoffs: …` and exits 1. — `packages/harness/test/handoffs-cli.test.ts`
- **AC-9:** Given a handoff whose spec is `implemented` (and one whose spec is `superseded`), when `checkHandoffs()` runs, then it returns `handoffs: docs/handoffs/<file>: spec is implemented; delete this handoff` (and the `superseded` form); the repo's own handoffs pass. — `packages/harness/test/handoffs.test.ts`
- **AC-10:** Given `.claude/skills/resume/SKILL.md` and `AGENTS.md`, when the skills test runs, then the skill has the five required sections, its Steps name `pnpm handoffs`, the `Now:` line and `git branch -d`, its Never section forbids `git branch -D`, deleting remote branches and re-approving a plan, and the `AGENTS.md` Skills table and Commands list `resume` and `pnpm handoffs`. — `packages/harness/test/skills.test.ts`
- **AC-6 (live procedure):** Given a local session on a Pro or Max plan, with the Limits row set to `1` in an uncommitted edit, when the human sends any prompt, then the status line shows `5h n%`, `.claude/usage.json` exists, and on the next tool call the model gets the `usage-watch:` reminder, updates the handoff and ends. Restore the row afterwards. — results recorded below after merge.

## Slices

| #   | ACs                    | What ships                                                                                                                                   | Est. core lines |
| --- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-6 | Walking skeleton: status line script, `usage-watch` hook, their settings entries, the `.gitignore` lines and the Limits row; the live check. | 320             |
| 2   | AC-4, AC-5             | The Sessions rule, the template's `Now:` line, and `spec: none` handoffs in `checkHandoffs()`.                                               | 140             |
| 3   | AC-7, AC-10            | Pick-up: `pnpm handoffs` open list and the `resume` skill (pick-up steps; its cleanup step points at slice 4).                               | 280             |
| 4   | AC-8, AC-9             | Cleanup: `cleanup:` lines in `pnpm handoffs`, the stale-handoff check, and `resume` asks before it removes a worktree.                       | 220             |

Slice 1 stays one slice: the hook has nothing to read without the status line, and the status line alone changes no behaviour.

## Open questions

- The project `statusLine` replaces a person's own status line from `~/.claude/settings.json` (project settings win). → default: ship it; a person who wants their own sets `statusLine` in `.claude/settings.local.json` and loses the warning, or calls `statusline.mjs` from their script. `docs/setup.md` says so.
- Threshold. → default: 85%. The 5-hour window moves fast near the end; 85 leaves room for one step and the handoff.
- Warn once, or again at 95%? → default: once per session per window. A second reminder adds context the session is short of.
- `PostToolUse` on every tool, or only `UserPromptSubmit`? → default: both. A long autonomous run gets no prompt for hours; the file read costs a few milliseconds.
- Where pick-up and cleanup instructions live. → default: a `resume` skill, loaded only when used, plus one `AGENTS.md` Sessions line pointing at it; `AGENTS.md` is near its size cap (context-budget).
- Cleanup of merged local branches. → default: `resume` lists them and asks once, then `git branch -d` (refuses an unmerged branch). Branch deletion is destructive git under Boundaries, so it is never silent.
- `git branch -d` also refuses a squash-merged branch with no upstream. → default: keep `-d`; `resume` reports each refused branch and gives the human the `git branch -D` command.
- Should `resume` commit the deleted handoff files itself? → default: no; it deletes them in the working tree and asks the human once, then uses `open-pr` (Boundaries: commit only when asked).
- Does `statusLine.command` expand `$CLAUDE_PROJECT_DIR`? → default: assume yes, as hooks do; slice 1's plan checks the docs, and falls back to a path relative to the project root.

## Decisions

Product-owner decisions, dated.

- 2026-12-17: Sam approved the spec with every open question at its default.
- 2026-12-27: Slice 1 takes the reminder's last sentence from the template, where Sam chose it on 2026-12-26 (`sam-bush-projects/ai-bootstrap` PR 114). It said "Do not commit or push unless the human asked", which contradicts `approval-rules`; it now points at `AGENTS.md` Boundaries. No criterion changed.
- 2026-12-27 (written down by the main session, not a decision of Sam's): Behaviour now says that `usage-watch` is silent in a subagent, as the template's merged hook already is. No criterion changed.
- 2026-12-27: Sam chose "Use the updated rules" on a decision card: travel-map takes the template's cleanup rules (`sam-bush-projects/ai-bootstrap` PRs 119, 121 and 124). Behaviour, AC-8 and slice 4's row now match. The card named points 2 to 4; point 5 is the template's rule, taken with them:
  1. The six handoffs of already implemented specs are deleted first, in a docs-only PR, so slice 4 stays under the 600-line cap.
  2. A local branch counts as merged if merging it into `origin/main` would change nothing, checked offline with `git merge-tree`. The old rule, "its tip is in `origin/main`", misses a squash-merged branch. The new rule can miss a branch if main has since changed the same lines.
  3. Local `main` is never listed, and `resume` asks before it removes a worktree: a worktree with no commits yet also counts as merged.
  4. A handoff is deleted once its spec is `implemented` or `superseded`; git history keeps it. `docs/specs/session-per-slice.md`, which kept it, is updated to match in its own PR.
  5. `resume` keeps the safe `git branch -d`, and gives the human the `git branch -D` command for a branch it refuses.

## Dependencies

- session-per-slice (handoff files, `checkHandoffs()`).
- context-budget slice 2 (the Sessions handoff-trigger bullet). Slice 2 here extends that bullet, so it is built after it; `AGENTS.md` is near its size cap, so the rule is one bullet.
- hooks (`run.sh` launcher).
- skills (the five sections every skill has; `skills.test.ts`).

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.
