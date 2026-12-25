---
status: implemented
phase: harness
packages: [root, harness]
---

# pre-push-review: no push without a clean in-session review of exactly what is pushed

## Problem

The in-session `reviewer` is a step in `open-pr` and `implement-spec`, but nothing makes the agent run it. An agent can skip it, run it on an older diff, or keep pushing after it reported blocking findings, and the first reviewer that sees the change is then the human. The maintainer wants the review loop inside the agent loop: before any `git push`, Claude has reviewed its own change, fixed what the review found, and the review it passed covers exactly the content being pushed.

## Scope

**In:**

- A `review-record` hook (SubagentStop, matcher `reviewer`) that records a passing review against a hash of the reviewed content.
- A `review-gate` hook (PreToolUse, Bash) that denies `git push` unless the pushed content has a passing review on record.
- The record store, `.claude/reviews/`, ignored by git.
- A human unlock for the gate alone, and docs: `AGENTS.md` Hooks, `open-pr`, the `reviewer` report format, the hooks fixture README.

**Out:**

- The CI reviewer (`ai-review.yml`) → unchanged, still opt-in (pr-loop).
- Changing what the reviewer checks, or how many rounds `implement-spec` runs → subagents and vertical-slices.
- Gating `git commit` → not needed: the pre-commit hook already runs `pnpm check`, and a commit stays local.
- Copying the hooks into job-alerts or Portfolio → each project picks it up when it next syncs from the template.

## Behaviour

**Reviewed content.** The hooks identify content by a git tree hash, not a commit:

- At review time, `review-record` takes a snapshot of the working tree: a temporary index (`GIT_INDEX_FILE` in the OS temp directory) loaded from `HEAD`, then `git add -A`, then `git write-tree`. This includes uncommitted and untracked files that `.gitignore` does not ignore, so a review run before the commit (as `open-pr` does today) and a review run after it give the same hash for the same content.
- At push time, `review-gate` takes `git rev-parse <source>^{tree}` for each pushed source.
- They match only when the pushed commit has exactly the content the reviewer saw. A new commit with new content needs a new review. Amending only the message does not.

**review-record (SubagentStop, matcher `reviewer`).**

- Reads the report from `last_assistant_message`. If that has no `### Status` heading, it reads the `message` of the last `SubagentHandback` tool call in `agent_transcript_path`.
- The review **passes** when `### Status` starts with `complete` and `### Blocking` has no list item other than `None`.
- On a pass, it writes `.claude/reviews/<tree>.json`: `{ "tree", "head", "agent_id", "recorded_at" }`, and prints nothing.
- Otherwise it writes nothing and warns (`{"systemMessage": "hooks: warning: review-record: not recorded: <reason>"}`), where the reason is `blocking findings`, `status partial`, `no report found` or the git error.
- It never blocks the subagent from stopping. It fails open: on an error it warns, and the gate then denies the push.

**review-gate (PreToolUse, Bash).** Looks at commands in command position only, as `merge-guard` does (shared parser in `.claude/hooks/lib/shell.mjs`):

- `git push` with no refspec pushes `HEAD`. A refspec `src:dst` pushes `src`; `src` alone pushes `src`.
- Deleting a remote branch (`:dst`, `--delete`, `-d`) pushes no content and is allowed.
- `--all`, `--mirror` and `--tags` are denied: push one branch.
- Each source's tree must have `.claude/reviews/<tree>.json`. If not, it denies with exit 2 and: `review-gate: denied: no passing in-session review of the content you are pushing (tree <short>). Run the reviewer subagent with only the spec path and the base ref, fix any blocking findings, commit, and push again.`
- Any git error denies (fails closed). Other commands are allowed.
- **Unlock:** `AI_BOOTSTRAP_REVIEW_GATE=off`, set in the environment Claude Code was started with, allows every push. `AI_BOOTSTRAP_HOOKS=off` still turns off every hook. The agent cannot set either: hooks inherit Claude Code's environment, not a Bash command's.

**Why the record is hard to fake by accident.** `.claude/` is read-only to sandboxed Bash, and Edit and Write on `.claude/**` ask the human. Only the hook, which Claude Code runs outside the sandbox, writes records. Like every hook, this prevents accidents; it is not a security boundary.

## Acceptance criteria

- **AC-1:** Given a temp git repo (made with `cleanEnv()`) with a commit on a branch and an empty `.claude/reviews/`, when `review-gate` gets `git push origin feature`, then it exits 2 and stderr starts with `review-gate: denied: no passing in-session review` and names the short tree hash. — `packages/harness/test/hooks-review.test.ts`
- **AC-2:** Given the same repo with uncommitted and untracked changes, when `review-record` gets a SubagentStop input for `reviewer` whose report has `### Blocking` with `- None` and `### Status` `complete`, then `.claude/reviews/<tree>.json` exists with `tree`, `head`, `agent_id` and `recorded_at`. After the agent commits exactly those files, `review-gate` allows `git push origin feature`, and allows it again after a message-only amend. — `hooks-review.test.ts`
- **AC-3:** Given reports with a blocking finding, with `### Status` `partial`, and with no report at all, when `review-record` runs, then no record is written and stdout is a `systemMessage` naming `blocking findings`, `status partial` and `no report found` in turn; the exit code is 0 each time. — `hooks-review.test.ts`
- **AC-4:** Given a recorded review, when the agent commits one more change and `review-gate` gets `git push origin feature`, then it denies. — `hooks-review.test.ts`
- **AC-5:** Given `.claude/settings.json` and `.gitignore`, when the test reads them, then SubagentStop with matcher `reviewer` runs `run.sh review-record`, PreToolUse with matcher `Bash` runs `run.sh review-gate`, and `.gitignore` lists `.claude/reviews/`. With no Node found, `run.sh review-gate` denies like the other guards. The `hooks` AC-1 test lists the two new hooks. — `packages/harness/test/hooks-config.test.ts`
- **AC-6:** Given the gate, when it gets each case in `test/fixtures/hooks/review.json`, then it gives the listed verdict: no refspec (pushes `HEAD`), `HEAD:x`, `feature:x`, `-u origin x`, `git -C <dir> push origin x`, a push after `&&`, and a quoted `"git push"` inside an `echo` (allowed); `:x`, `--delete x` and `-d x` allowed without a record; `--all`, `--mirror` and `--tags` denied with `push one branch`; a source that doesn't exist denied as a git error. — `hooks-review.test.ts`
- **AC-7:** Given `AI_BOOTSTRAP_REVIEW_GATE=off` in the launcher's environment, when `run.sh review-gate` gets an unreviewed push, then it exits 0; with the variable unset it exits 2; `run.sh merge-guard` still denies a push to `main` with the variable set. — `packages/harness/test/hooks-launcher.test.ts`
- **AC-8:** Given a SubagentStop input whose `last_assistant_message` has no report and whose `agent_transcript_path` is a fixture transcript with a `SubagentHandback` call carrying a passing report, when `review-record` runs, then the record is written. — `hooks-review.test.ts`
- **AC-9:** Given the docs, when the test reads them, then: the `AGENTS.md` Hooks table has `review-record` and `review-gate` rows, and Known gaps names the unlock; `open-pr` says the push is gated and that a fix after the review needs a new review; the `reviewer` Report format writes `- None` under an empty `### Blocking`; `docs/setup.md` has no new row (no human setup). — `packages/harness/test/pre-push-review.test.ts`
- **AC-10 (live procedure):** On the maintainer's VM in `~/repositories/ai-bootstrap`, in a Claude Code session on a scratch branch with one edited file: ask Claude to push without a review; the push is denied with `review-gate: denied:`. Ask it to run the `reviewer` (spec path and `origin/main`), then push; `ls .claude/reviews/` shows one file and the push succeeds. Results recorded below after merge.

## Slices

| #   | ACs                           | What ships                                                                                                                                                                                 | Est. core lines |
| --- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-5, AC-8  | Walking skeleton: a passing reviewer run records the tree (from its final message or its handback), and `git push origin <branch>` is denied without a matching record. Wired in settings. | 390             |
| 2   | AC-4, AC-6, AC-7, AC-9, AC-10 | New content needs a new review, every push form, the gate's own unlock, docs, and the live check on the VM.                                                                                | 300             |

## Open questions

- Should a review with only should-fix findings let the push through? → default: yes. Only Blocking stops the push; `open-pr` already lists unfixed should-fix findings under the PR's Risks.
- Should untracked files count as reviewed content? → default: yes, so the pushed tree must equal what the reviewer could see. A stray untracked file left out of the commit means a new review.
- Do records expire? → default: no. They are tiny, keyed by content and ignored by git; `rm -rf .claude/reviews` clears them.
- Does the gate apply to fix pushes on an open PR too? → default: yes, every push. A fix is new content.

## Decisions

- 2026-12-13: Approved as written, with every open question's default: only Blocking findings stop the push; untracked files count as reviewed content; records never expire; the gate applies to every push, including fixes on an open PR.
- 2026-12-13: Slice 1 plan approved, with AC-8 (handback fallback) moved into slice 1 and AC-4 into slice 2, because subagents here hand their report back through `SubagentHandback`; without AC-8, slice 1 would deny every push.
- 2026-12-13: Slice 1 shipped at about 580 core lines (estimate 390; about half is tests). The maintainer chose one PR over a split, with the overrun listed under the PR's Risks. The table keeps the estimate, since `checkSpecSlices()` rejects an estimate over budget.
- 2026-12-13: Slice 2 plan approved, option A: AC-10 gets a row in `docs/setup.md` Pending live procedures; AC-9 checks only that the human setup table has no row for this spec. The gate also follows `cd <dir>` and `git -C <dir>`; `--git-dir` and `--work-tree` deny.

## Dependencies

- hooks (launcher, `lib/shell.mjs`, `lib/protocol.mjs`), guardrails (`.claude/` read-only to the sandbox), subagents (`reviewer` report format).
- Coordinate with vertical-slices slices 2 and 3, which edit `open-pr`, `implement-spec` and `reviewer.md`. This spec changes only one step note in `open-pr` and one line in the reviewer's Report format.

## Live procedure results

- **AC-10, 2026-12-16:** on the `claude` VM in `~/repositories/ai-bootstrap`, in a Claude Code session started in the repo (hooks and sandbox loaded), on a scratch branch `scratch/review-gate-live` from `origin/main` with one new file, committed as `c993f19`.
  - Push without a review: denied with `review-gate: denied: no passing in-session review of the content you are pushing (tree 1548e7c). Run the reviewer subagent with only the spec path and the base ref, fix any blocking findings, commit, and push again.`
  - The `reviewer`, given only the spec path and `origin/main`, reported `complete` with no blocking findings. `ls .claude/reviews/` then showed one file, `1548e7c2…22cd.json`, matching the tree in the denial.
  - The second `git push origin scratch/review-gate-live` succeeded (`* [new branch]`). `git push origin --delete scratch/review-gate-live` was allowed without a record, and both scratch branches were deleted.
  - Passed.
