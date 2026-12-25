---
status: approved
phase: harness
packages: [root, harness]
---

# merge-main-before-push: no push of a branch that is behind main

## Problem

An agent branches from `origin/main` once, at the start of `open-pr`, and never looks at `main` again. When other PRs merge in the meantime, the conflict shows up only on GitHub, after the push, and a human has to ask for a fix. On 2026-12-16 PRs #36 and #39 both hit conflicts in shared tables (the spec index, `docs/setup.md`) this way. The maintainer wants the agent to merge the latest `main` into its branch before every push, so conflicts are found and resolved in session, and the review and `pnpm check` run on the merged result.

## Scope

**In:**

- A new check in the `review-gate` hook: `git push` is denied when a pushed source does not contain `origin/main`.
- `open-pr`: after the commit and before the push (start of step 7), fetch and merge `main`; step 11 fix pushes do the same.
- Docs: the `AGENTS.md` Hooks row and Known gaps for `review-gate`, and the conflict rules in `open-pr`.

**Out:**

- Rebasing onto `main` → never: a rebase rewrites pushed history and needs a force-push, which `merge-guard` denies.
- A required "branch up to date" setting on GitHub → already in `docs/github/ruleset-main.json` (pr-loop); it catches the same thing only after the push.
- Fetching inside the hook → not done: hooks stay offline. `open-pr` fetches just before it merges (see Open questions).
- Copying the change into job-alerts or Portfolio → each project picks it up when it next syncs from the template.

## Behaviour

**open-pr, start of step 7 (after the commit, before the push):**

The merge runs on a clean tree: the change is already committed (steps 4 to 6), so git never refuses with "local changes would be overwritten", and the merge commit stays on the branch that is pushed.

```sh
git fetch origin main
git merge --no-edit origin/main
```

- Already up to date (the usual case right after step 3 cut the branch from a fresh `origin/main`): the tree is unchanged, so the step 2 review still covers it. Push.
- Merged cleanly: run `pnpm check` again, run a new review round (the tree changed), then push.
- Conflicts: resolve each one so both sides' intent survives (for a table, keep both rows), `git add` the files by name, `git commit --no-edit`, run `pnpm check`, run a new review round, then push. If a conflict needs a product decision, or the merge fails because main changed `.claude/` (read-only to sandboxed Bash), `git merge --abort` and stop: ask the human to run `git merge origin/main` in the worktree from their own shell.
- Step 11 (fix pushes on an open PR, the #36/#39 case): commit the fix (steps 4 to 6), then the same fetch and merge, `pnpm check`, a new review round, and push.
- No numbered step is added, so step 11 keeps its number.

**review-gate, new check.** For each pushed source (the same sources as today; deletions push nothing and are still allowed):

- It runs `git merge-base --is-ancestor origin/main <src>` in the repo.
- If `origin/main` is not an ancestor, it denies with exit 2 and: `review-gate: denied: <src> is behind origin/main. Run git fetch origin main and git merge --no-edit origin/main, resolve any conflicts, run pnpm check, review again, and push again.`
- This check runs before the review-record check, so the agent merges first and reviews once, on the merged tree.
- If `origin/main` does not exist (no fetch yet, or a repo whose default branch has another name), it denies as a git error, like every other git failure (fails closed).
- It reads the local `origin/main` ref only. A stale ref passes; `open-pr` keeps it fresh by fetching right before the merge.
- `AI_BOOTSTRAP_REVIEW_GATE=off` still allows every push, this check included.

## Acceptance criteria

- **AC-1:** Given a temp git repo (made with `cleanEnv()`) where `origin/main` has a commit that branch `feature` lacks, and `.claude/reviews/` has a record for `feature`'s tree, when `review-gate` gets `git push origin feature`, then it exits 2 and stderr starts with `review-gate: denied: feature is behind origin/main`. — `packages/harness/test/hooks-review.test.ts`
- **AC-2:** Given the same repo, when `feature` merges `origin/main` and a passing `review-record` run records the merged tree, then `review-gate` allows `git push origin feature`. With the record from before the merge only, it denies with `no passing in-session review`. — `hooks-review.test.ts`
- **AC-3:** Given a repo with no `origin/main` ref, when `review-gate` gets `git push origin feature`, then it exits 2 and names `origin/main`; when it gets `git push origin --delete feature` on a branch behind `origin/main`, then it exits 0. The existing pre-push-review cases still pass, with the shared test repo given an `origin/main` ref at its first commit. — `hooks-review.test.ts`
- **AC-4:** Given the docs, when the test reads them, then: `open-pr` runs `git fetch origin main` and `git merge --no-edit origin/main` in step 7 before `git push origin <branch>` and in step 11, names `git merge --abort` in its conflict rule, and lists an unresolvable conflict under Stop and report if; the `AGENTS.md` `review-gate` Hooks row says it denies a branch behind `origin/main`, and its Known gaps name the stale local ref. — `packages/harness/test/merge-main-before-push.test.ts`
- **AC-5 (live procedure):** On the maintainer's VM in `~/repositories/ai-bootstrap`, in a Claude Code session with the hooks loaded: push a scratch branch cut from `origin/main~1` with one committed new file, as if its PR were already open. Then add a second commit and ask Claude to push the fix with `open-pr` step 11. Expected: Claude runs `git fetch origin main` and `git merge --no-edit origin/main` after the commit and before the push, `git merge-base --is-ancestor origin/main HEAD` exits 0, `git log --oneline -3` shows the merge commit, and the push succeeds after a new review round. Then, on a second scratch branch from `origin/main~1` with one commit, run the reviewer and ask Claude to push without merging: the push is denied with `is behind origin/main`. Delete both scratch branches. Results recorded below after merge.

## Slices

| #   | ACs                          | What ships                                                                                                                                                    | Est. core lines |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: `review-gate` denies a push behind `origin/main`, `open-pr` merges `main` after the commit and before every push, docs, and the live check. | 220             |

## Open questions

- Should the hook fetch `origin main` itself, so a stale ref can't pass? → default: no. Hooks stay offline and fast; `open-pr` fetches right before it merges, and GitHub's up-to-date rule is the backstop.
- Merge or rebase? → default: merge (`--no-edit`). A rebase needs a force-push once the branch is pushed, which the guards deny.
- Should the gate check `origin/main` or the PR's real base (a stacked slice's parent branch)? → default: `origin/main` only. A stacked slice merges `main` too; its parent's changes come in when the parent merges.
- When `origin/main` is missing, deny or allow? → default: deny (fails closed), with the message naming `origin/main`. A project with another default branch edits the ref in `review-gate.mjs`.

## Decisions

- 2026-12-16: Approved as written, with every open question's default: the hook does not fetch; merge, not rebase; the gate checks `origin/main` only; a missing `origin/main` denies.
- 2026-12-16: Slice 1 plan approved. The fetch and merge go into an existing `open-pr` step, not a new numbered step, so step 11 keeps its number. The slice 1 PR also adds the AC-5 row to `docs/setup.md` and the Specs line to `packages/harness/AGENTS.md`.
- 2026-12-16: Behaviour revised after the spec-only review: the merge moves from before the review (step 1) to after the commit and before the push (step 7), because a merge on uncommitted work is refused when main changed the same file, and step 3 cut a new branch after it. AC-4 and AC-5 text changed to match. The maintainer approved the revision the same day.
- 2026-12-16: Slice 1 measured 449 core lines with the spec (budget 400). The maintainer chose a split: this spec lands alone in its own PR first, and slice 1 (the hook, `open-pr`, docs and tests) follows in a second PR stacked on it.

## Dependencies

- pre-push-review (`review-gate`, `review-record`, the review fixtures and `makeGitRepo` in `hooks-helpers.ts`).
- open-pr skill (skills spec) and the guardrails note that `.claude/` is read-only to sandboxed Bash.

## Live procedure results

Filled in after merge.
