---
status: implemented
phase: harness
packages: [root, harness]
---

# conflict-autofix: fix open PRs' merge conflicts in CI as soon as main moves

## Problem

When one PR merges, other open PRs that touched the same lines start to conflict with `main`. On 2026-12-16 and 2026-12-17 the maintainer had to ask Claude, PR by PR, to merge `main` again in ai-bootstrap, job-alerts and Portfolio, most often for the spec index in `docs/specs/README.md`. `merge-main-before-push` fixes this only when an agent is still in session, and `cross-pr-conflicts` only warns. The maintainer wants conflicts fixed without being asked, driven by the merge itself and not by polling, and wants the spec index to stop conflicting as often in the first place.

## Scope

**In:**

- `scripts/conflict-autofix.mjs` (Node built-ins and local git only), behind `pnpm conflict:autofix`. It lists the open PRs that conflict with `origin/main` and may be fixed, using `git merge-tree --write-tree` (git 2.38 or later).
- `.github/workflows/conflict-autofix.yml`: runs each time a PR merges (through `workflow_run`, when the `ci` run for the push to `main` is requested) and on `workflow_dispatch`. For each listed PR it merges `main` into the PR branch, has Claude resolve the conflicted files with `anthropics/claude-code-action`, and pushes the merge commit to the PR branch. If Claude can't resolve it, it comments on the PR and labels it instead.
- A spec index that rarely conflicts: rows in slug order, one unpadded line each, so two PRs that each add a spec touch different lines.
- Docs: `AGENTS.md` (Commands, Architecture map, Limits, Pull requests), `open-pr`, `docs/setup.md`, `docs/specs/README.md`.

**Out:** (each item says where it goes instead)

- Polling, a cron job or an outside webhook server → not needed: GitHub already starts the `ci` run on the push to `main` when a PR merges, and that run's `workflow_run` event starts this workflow.
- PRs from forks → never: a fork's branch can't be pushed with the repository's token, and its content is untrusted.
- Rebasing a PR branch → never: a rebase needs a force-push, which `merge-guard` denies. The fix is a merge commit, like `open-pr` step 7.
- Running `pnpm install` or `pnpm check` in the fix job → never: that runs PR code next to a write token. The PR's own CI runs on the pushed merge commit.
- Warning about conflicts between two open PRs before either merges → `cross-pr-conflicts`.
- Other shared tables (`AGENTS.md` Limits and Architecture map, `docs/setup.md`) → the resolver handles their conflicts; making them conflict less is a separate spec if a retro asks for it.
- Copying this into job-alerts and Portfolio → `template-sync`, adapted per repo (npm in Portfolio, `master` as its default branch).

## Behaviour

**`pnpm conflict:autofix --list [--only <n>]`** reads the open PRs as JSON on stdin (the output of `gh api 'repos/{owner}/{repo}/pulls?state=open&base=main&per_page=100'`), and for each PR:

1. Skips it, with a reason on stderr, if it is from a fork (`head.repo.full_name` is not the base repo), a draft (an agent marks a PR draft while it fixes it, `open-pr` step 11), labelled `conflict-autofix-failed` or `no-conflict-autofix`, or its branch name doesn't match `^[A-Za-z0-9][A-Za-z0-9._/-]*$` (the name goes into the prompt and the tool allowlist) or starts with `refs/` (pushing to it could name another branch). With `--only <n>`, every other PR is skipped, and PR `<n>` is not skipped for being a draft; the other skips still apply.
2. Fetches nothing itself: the workflow has fetched each head as `refs/remotes/origin/pr/<n>`.
3. Runs `git merge-tree --write-tree --name-only --no-messages origin/main origin/pr/<n>`. Exit 1 means conflicts; the conflicted paths follow the tree id.

It prints one JSON array, oldest PR first, at most 5 entries (`[{"number":12,"branch":"claude/x","files":["docs/specs/README.md"]}]`), and exits 0. Past 5, it prints `conflict-autofix: <k> more conflicting PRs left for the next run` on stderr. Bad JSON on stdin, a missing ref, or git older than 2.38: nothing on stdout, one `conflict-autofix:` line on stderr, exit 2.

**`.github/workflows/conflict-autofix.yml`:**

- Triggers: `workflow_run` of `ci` (`types: [requested]`, `branches: [main]`), and `workflow_dispatch` with an optional `pr` number input (passed as `--only`). Job `find` runs only for a dispatch, or when `github.event.workflow_run.event == 'push'`, so a PR's own `ci` run never starts a fix. The trigger can't be `push` itself: `claude-code-action` rejects that event (`Unsupported event type: push`). One run at a time: `concurrency: conflict-autofix`, `cancel-in-progress: false`, so a merge that lands mid-run queues the next run instead of stopping a fix halfway.
- Job `find` (`contents: read`, `pull-requests: read`, 5 minutes): checks out the default branch (`actions/checkout@v7`, `fetch-depth: 0`), so the script that runs is `main`'s, fetches every open PR head, and runs `node scripts/conflict-autofix.mjs --list`. If the `CLAUDE_CODE_OAUTH_TOKEN` secret is not set, it writes a notice to the job summary and lists nothing, so the run stays green.
- Job `fix` (needs `find`; matrix over the list; `max-parallel: 1`; 15 minutes; `contents: write`, `pull-requests: write`, `issues: write`, `id-token: write`):
  1. Checks out the PR branch with full history and runs `git merge --no-commit --no-ff origin/main`. If it merges cleanly after all (the branch moved since `find`), it stops without pushing.
  2. Runs `anthropics/claude-code-action@v1` with `claude_code_oauth_token: ${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}` and **no** `github_token` input, so it authenticates as the Claude GitHub App and its push starts the PR's CI (a push made with `GITHUB_TOKEN` starts no workflows). `allowed_bots: github-merge-queue[bot]` is set, because the merge queue's push to `main` runs as that bot and the action refuses unlisted bots. The prompt names the PR, the conflicted files and the rules: keep both sides' intent (for a table, keep both rows in the table's order); edit only conflicted files; keep each file's final newline; if a conflict needs a product decision or a file can't be edited as text, change nothing and stop; otherwise `git add` the files, `git commit --no-edit`, and `git push origin HEAD:<branch>`.
  3. `claude_args`: `--setting-sources user` (the PR branch's own `.claude/settings.json` doesn't load: its hooks would run PR code next to a write token and deny the push, and nobody can answer its `ask` rules in CI), `--max-turns 20`, the sandbox off (hosted runners can't start it, as for `ai-review`), `pnpm`, `npm`, `npx` and `node` denied, and `--allowedTools "Read,Edit,Grep,Glob,Bash(git status:*),Bash(git diff:*),Bash(git log:*),Bash(git show:*),Bash(git add:*),Bash(git commit:*),Bash(git push origin HEAD:<branch>)"`.
  4. A last step (`if: always()`) checks that the remote branch now contains this run's `origin/main` (`git merge-base --is-ancestor`). If not, it adds the `conflict-autofix-failed` label and creates or edits one comment starting `<!-- conflict-autofix -->` that names the files and says `Merge main by hand (open-pr step 11), then remove the label.` Claude declining, or running out of turns or time, gets the label. If the Claude step breaks for a reason that isn't the PR's (token, quota, outage), the job fails and the PR gets no label, so the next run tries it again. The job also fails on a script or API error.
- With the label on, later runs skip the PR, so a conflict Claude can't fix costs one try, not one per merge.

**`open-pr` step 11:** after the agent merges `main` by hand and pushes, it removes the `conflict-autofix-failed` label if the PR has it (`gh api -X DELETE repos/{owner}/{repo}/issues/<n>/labels/conflict-autofix-failed`).

**Spec index:**

- The Index table in `docs/specs/README.md` has its rows in slug order, each on one line with single spaces around cells and no padding, under a `<!-- prettier-ignore -->` comment, so Prettier never realigns the whole table.
- `checkSpecIndex()` also fails when the rows are out of slug order or padded: `docs/specs/README.md: Index rows must be in slug order (<slug> before <slug>)`.
- The README Workflow and `write-spec` step 9 say to add the row in slug order. Two PRs that add specs with slugs that don't sort next to each other then merge cleanly.

## Acceptance criteria

- **AC-1:** Given a temp SHA-256 git repo (made with `cleanEnv()`) with `origin/main` and refs `origin/pr/1` (edits the same line of `docs/specs/README.md` as `main`), `origin/pr/2` (edits another file), `origin/pr/3` (conflicts, draft), `origin/pr/4` (conflicts, labelled `conflict-autofix-failed`) and `origin/pr/5` (conflicts, from a fork), when `conflict-autofix.mjs --list` reads the matching PR JSON, then stdout is a JSON array with one entry `{number: 1, branch, files: ["docs/specs/README.md"]}`, it exits 0, stderr names why 3, 4 and 5 were skipped, and `git status --porcelain` and `git for-each-ref` are unchanged. With `--only 2` the array is empty. With `--only 3` it has the draft PR 3, and with `--only 4` or `--only 5` it is empty. — `packages/harness/test/conflict-autofix.test.ts`
- **AC-2:** Given 7 conflicting PRs, when `--list` runs, then the array has the 5 oldest and stderr has `conflict-autofix: 2 more conflicting PRs left for the next run`; given bad JSON on stdin or a PR whose ref is missing, it prints nothing on stdout, one `conflict-autofix:` line on stderr, and exits 2; given a conflicting PR whose branch name has a character outside `A-Za-z0-9._/-`, it is skipped with a reason on stderr. — `conflict-autofix.test.ts`
- **AC-3:** Given `.github/workflows/conflict-autofix.yml`, when the test parses it, then it triggers on `workflow_run` of `ci` (`requested`, branch `main`) and `workflow_dispatch` only; job `find` runs on a `workflow_run` only when that run's event is `push`; has concurrency group `conflict-autofix` with `cancel-in-progress: false`; job `find` has permissions `contents: read` and `pull-requests: read` only, checks out the default branch with `actions/checkout@v7` and `fetch-depth: 0`, and skips with a notice when the secret is unset; job `fix` has `max-parallel: 1`, `timeout-minutes: 15`, the four permissions above, uses `anthropics/claude-code-action@v1` with `claude_code_oauth_token` and no `github_token`, and its `claude_args` has `--setting-sources user` and `--max-turns 20`, denies `pnpm`, `npm`, `npx` and `node`, and allows no Bash command outside the list above; no step runs `pnpm` or `npm`; the last step runs `if: always()` and writes the `<!-- conflict-autofix -->` comment and label. — `packages/harness/test/conflict-autofix-docs.test.ts`
- **AC-4:** Given the docs, when the test reads them, then `package.json` has the `conflict:autofix` script; `AGENTS.md` Commands and Architecture map name `scripts/conflict-autofix.mjs` and the workflow; the Limits table has rows for the fix job's `--max-turns` (20), its timeout (15 min) and PRs per run (5); Pull requests says the workflow pushes merge commits to same-repo PRs and never to forks; `docs/setup.md` has rows for the secret, the Claude GitHub App and the two labels; `open-pr` step 11 removes the `conflict-autofix-failed` label. — `conflict-autofix-docs.test.ts`
- **AC-5 (live procedure):** In `sam-bush-projects/ai-bootstrap`, after slice 1 merges and the human steps are done: open scratch PRs A and B from `origin/main` that each change the same line of `docs/scratch-conflict.md` (added by both, B's text different), and scratch PR C that adds `docs/scratch-binary.bin` with different random bytes than a copy pushed to a branch D. Merge A. Expected: one `conflict-autofix` run starts within a minute, finishes green, and pushes a merge commit to B authored through the Claude GitHub App; B's `ci` run starts on that commit; B no longer shows a conflict. Then merge D: C gets the `conflict-autofix-failed` label and one `<!-- conflict-autofix -->` comment, and no push. Merge one more scratch PR: the run skips C. Close and delete every scratch PR and branch, and revert A and D. Results recorded below.
- **AC-6:** Given `docs/specs/README.md`, when `checkSpecIndex()` runs, then it passes on the real file; given a copy with two rows swapped it returns `Index rows must be in slug order (<slug> before <slug>)`; given a copy with a padded row it returns an error naming the row. — `packages/harness/test/specs.test.ts`
- **AC-7:** Given a temp git repo whose `main` has the real Index table, and branches `a` and `b` that each add one row in slug order for slugs that don't sort next to each other, when the test runs `git merge-tree --write-tree a b`, then it exits 0 (no conflict). The README Workflow and `write-spec` step 9 say "in slug order". — `specs.test.ts`

## Slices

| #   | ACs                          | What ships                                                                                                                                 | Est. core lines |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: when a PR merges, CI finds the open PRs that now conflict, has Claude resolve each one and push the merge, or labels it. | 380             |
| 2   | AC-6, AC-7                   | A spec index that rarely conflicts: rows in slug order, unpadded, checked by `checkSpecIndex()`.                                           | 120             |

## Open questions

All settled; the answers are under Decisions.

- Which credential pays for Claude in CI? → default: `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token`, on the maintainer's subscription, the same secret `ai-review` uses. The other option is an `ANTHROPIC_API_KEY` billed per token. The workflow takes either; the human picks.
- Who pushes the merge commit? → default: Claude, through the Claude GitHub App (no `github_token`), so CI runs on it. The alternative, a separate app or a fine-grained PAT in a secret, adds a second credential to manage.
- Should drafts be fixed too? → default: no. A draft usually means an agent is mid-fix, and a CI push would race it. `workflow_dispatch` with `pr` fixes one by hand (`--only`, 2026-12-22).
- Merge queue: GitHub attributes a queue merge's push, and the `ci` run it starts, to a bot, and the action refuses bot actors unless listed in `allowed_bots`. → default was to leave it out while the queue was off. The queue is on now, so the workflow lists `github-merge-queue[bot]` (2026-12-22).
- Ship slice 2 (the index) first? It needs no secret and removes most of tonight's conflicts. → default: no, keep the order above, since the resolver is what was asked for; but the two touch different files, so slice 2 may run in parallel in its own thread.
- Land the spec alone first, as `cross-pr-conflicts` did? → default: yes. Slice 1 is near the 400-line target on its own.

## Decisions

Product-owner decisions, dated.

- 2026-12-17: Approved as written, with both slices and every open question's default: `CLAUDE_CODE_OAUTH_TOKEN` on the maintainer's subscription; Claude pushes through the Claude GitHub App (no `github_token`); drafts are skipped; no `allowed_bots` while the merge queue is off; the resolver slice ships first and the index slice may run in parallel; the spec landed alone first (PR 50). The Claude GitHub App is already installed on the repository, so that human step is done.

- 2026-12-22: Amended before slice 1 was built, approved by Sam with the slice 1 plan:
  - The trigger is `workflow_run` of `ci`, not `push`, because `claude-code-action` rejects `push` events. It still fires on each merge.
  - `claude_args` adds `--setting-sources user`.
  - `--only <n>` fixes a draft; the fork, label and branch-name skips still apply.
  - A PR with an unusual branch name is skipped.
  - Slice 1 ships as two PRs. The first has this amendment and moves the merge-tree helper out of `scripts/pr-conflicts.mjs` into `scripts/merge-tree.mjs`, with no behaviour change and no criterion of its own; `packages/harness/test/pr-conflicts.test.ts`, unedited, proves it. The second has AC-1 to AC-5.
- 2026-12-22: The merge queue is on, so the Claude step sets `allowed_bots: github-merge-queue[bot]` (checked: PR 65's queue merge ran `ci` on `main` as that actor). If the Claude step breaks for a reason that isn't the PR's (token, quota, outage), the job fails and doesn't label the PR; running out of turns or time does label it. A branch name that starts with `refs/` is skipped too, because pushing to it could name another branch. Proposed in PR 69; Sam confirms them by merging it.
- 2026-12-30: The prompt also tells Claude to keep each file's final newline. A merge in job-alerts dropped one, and Claude can't run Prettier here, so the PR's `check` went red. No criterion changes. Sam agreed to it for the template on 2026-12-30, and it is ported here (ai-bootstrap#147).

## Dependencies

- `merge-main-before-push` (`open-pr` step 11, which this slice extends).
- `pr-loop` (the `ai-review` workflow's pattern: claude-code-action, the sandbox off in CI, `pnpm` and `node` denied).
- The Claude GitHub App installed on the repository, and git 2.38 or later on the runner (`ubuntu-latest` has it).

## Live procedure results

- **AC-5: passed, 2026-12-23.** Scratch PRs: A = #76, B = #77, C = #78, D = #79. The last merge was #81, which removes A's file.
  - A and D were queued together and landed in one push at 19:16:16 UTC, not one after the other. One [run](https://github.com/sam-bush-projects/ai-bootstrap/actions/runs/51416622984) started 5 seconds later and finished green.
  - B: Claude kept both sides' text and pushed merge commit `12da915` as `claude[bot]`, 57 seconds after the merge. B's `ci` run started on that commit and passed, and GitHub showed no conflict.
  - C: got the `conflict-autofix-failed` label and one `<!-- conflict-autofix -->` comment. Nothing was pushed.
  - After #81 merged, the next [run](https://github.com/sam-bush-projects/ai-bootstrap/actions/runs/51420976714) logged `PR 78 skipped: labelled conflict-autofix-failed` and started no `fix` job.
  - Not covered: a merge commit that carries workflow file changes.

## Human-only steps

Before AC-5, in each repository that turns this on (exact commands, `{owner}/{repo}` filled in):

- Claude credential: run `claude setup-token` locally, then `gh secret set CLAUDE_CODE_OAUTH_TOKEN --repo {owner}/{repo}` and paste the token at the prompt. Verify: `gh secret list --repo {owner}/{repo}` names it. (If `ai-review` is already on, the secret exists.)
- Claude GitHub App: install https://github.com/apps/claude on the repository. Verify: the repo appears under the app's installation settings. Done for `sam-bush-projects/ai-bootstrap` (2026-12-17).
- Labels: `gh label create conflict-autofix-failed --repo {owner}/{repo}` and `gh label create no-conflict-autofix --repo {owner}/{repo}`. Verify: `gh label list --repo {owner}/{repo}` shows both (`--search conflict-autofix` missed one).
- To turn it off: `gh workflow disable conflict-autofix.yml --repo {owner}/{repo}`. To skip one PR: add the `no-conflict-autofix` label.
