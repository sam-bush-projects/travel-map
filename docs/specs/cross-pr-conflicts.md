---
status: approved
phase: harness
packages: [root, harness]
---

# cross-pr-conflicts: find conflicts between open PRs before either merges

## Problem

GitHub only checks whether a PR conflicts with `main`. Two open PRs that both edit the same lines (the spec index, `docs/setup.md`, the Limits table) both show green until one merges, and then the other needs a hand fix. On 2026-12-16 several agent PRs were open at once across ai-bootstrap, job-alerts and Portfolio, and the maintainer hit spec-index conflicts one after another. `merge-main-before-push` makes the agent merge `main` before each push, but `main` doesn't hold the other open PRs yet. The maintainer, and every project that copies the template, needs cross-PR conflicts reported while the PRs are still in review.

## Scope

**In:**

- `scripts/pr-conflicts.mjs` (Node built-ins and local git only), behind `pnpm pr:conflicts`. It simulates merges in memory with `git merge-tree --write-tree` (git 2.38 or later): no working tree changes, no temp branches.
- **Local check before every push** (option 3 of the request): `open-pr` step 7 and step 11 list the open PRs, fetch their heads, and run `pnpm pr:conflicts` after the `main` merge and before the push. A conflict is reported under the PR's Risks; it does not stop the push.
- **Pairwise CI check** (option 1): `.github/workflows/pr-conflicts.yml` runs on every PR event, checks every pair of open PRs into `main`, and keeps one comment on each PR that has a conflict. Advisory: never a required check, never red because of a conflict.
- **Merge queue readiness** (option 2, optional): `ci.yml` also triggers on `merge_group`, and `docs/github/ruleset-merge-queue.json` holds a ruleset that turns the queue on. A human decides whether to apply it.
- Docs: `AGENTS.md` (Commands, Architecture map, Pull requests), `open-pr`, `docs/setup.md`.

**Out:** (each item says where it goes instead)

- AI review of the combined diff of two clean-merging PRs (semantic conflicts) → not now: it costs subscription tokens on every pair, and the merge queue catches broken tests on the combined state. See Open questions.
- Rebasing or stacking onto the conflicting PR automatically → never automatic; the agent names the conflict and the human picks the merge order.
- Making shared tables conflict less (one row per line with no realignment, or a merge driver) → a separate spec if conflicts stay frequent.
- Copying this into job-alerts or Portfolio → each picks it up when it next syncs from the template. Portfolio is in a personal account, where GitHub offers no merge queue; it can still take options 1 and 3.
- The bootstrap prompt (`docs/harness-bootstrap-prompt.md`) → the next retro adds it.

## Behaviour

**`pnpm pr:conflicts [--head <ref>] <ref>...`** (local mode). `--head` defaults to `HEAD`. Each `<ref>` is an open PR's head, fetched as `refs/remotes/origin/pr/<n>`; it is shown as `#<n>`, any other ref by its name.

For each ref, in order:

1. Skip it if it is already in `--head` (`git merge-base --is-ancestor`), for example this branch's own PR.
2. Run `git merge-tree --write-tree --name-only --no-messages origin/main <ref>`. If it conflicts, print `pr-conflicts: #<n> conflicts with origin/main (GitHub shows it), skipped` and don't count it.
3. Run `git merge-tree --write-tree --name-only --no-messages <head> <ref>`. Exit 1 from git means conflicts: the conflicted paths follow the tree id.

| Case                                | stdout                                                                                                                                  | Exit |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| No refs                             | `pr-conflicts: no open PRs to check`                                                                                                    | 0    |
| No conflicts                        | `pr-conflicts: no conflicts with <m> open PRs`                                                                                          | 0    |
| Conflicts                           | one `pr-conflicts: HEAD conflicts with #<n> in <path>, <path>` line per PR, then `pr-conflicts: <k> of <m> open PRs conflict with HEAD` | 1    |
| Unknown ref, git too old, git error | nothing; one `pr-conflicts:` line on stderr (`needs git 2.38 or later` for git that lacks `--write-tree`)                               | 2    |

**`pnpm pr:conflicts --all --json <ref>...`** (CI mode). Checks every pair of refs with the same steps (a ref that conflicts with `origin/main` sits out of every pair). Prints one JSON object and exits 0, or 2 on a git error:

```json
{
  "mainConflicts": ["12"],
  "comments": { "14": "<markdown>", "15": "<markdown>" }
}
```

`comments` has an entry for every ref in at least one conflicting pair. Its body starts with `<!-- pr-conflicts -->`, then a table `| PR | Files |` with one row per other PR (cells escape `\` then `|`), then: `Whichever PR merges second needs main merged again (open-pr step 11).`

**`open-pr` step 7 and step 11, after the `main` merge and before the push:**

```sh
gh api 'repos/{owner}/{repo}/pulls?state=open&base=main&per_page=100' --jq '.[].number'
git fetch origin +refs/pull/<n>/head:refs/remotes/origin/pr/<n> ...
pnpm pr:conflicts origin/pr/<n> ...
```

- Exit 0: push.
- Exit 1: push anyway, and list each conflict under the PR's Risks: `Conflicts with #<n> in <paths>. Whichever merges second merges main again.` In the hand-over, name the PRs so the human can pick the merge order. Never rebase onto, or edit, the other PR.
- Exit 2: push, and report its `pr-conflicts:` line under Risks as a skipped check.

**`.github/workflows/pr-conflicts.yml`:**

- On `pull_request` (`opened`, `synchronize`, `reopened`, `ready_for_review`, `closed`) into `main`. One run at a time for the repo (`concurrency: pr-conflicts`, `queue: max`): the others wait, up to 100, and none is cancelled, so no PR is left with a cancelled check that `pnpm pr:queue` refuses. Every run recomputes all pairs, so the last run has the final word.
- `permissions: contents: read, pull-requests: write`. Timeout 5 minutes.
- Checks out the **default branch** (`actions/checkout@v7`, `fetch-depth: 0`), so the script that runs is `main`'s, never the PR's. It fetches each open PR's head as a ref, one PR at a time, and runs no PR code. GitHub can take a few seconds to make the ref of a new PR: a failed fetch is tried again twice, 5 seconds apart, then the PR is left out of this run and named in the job summary.
- Runs `node scripts/pr-conflicts.mjs --all --json` over the open PRs. For each PR in `comments`, it creates or edits the one comment starting with `<!-- pr-conflicts -->`. A PR that was not checked (left out above, or in `mainConflicts`) keeps its comment as it is. For any other open PR that has such a comment and is no longer in `comments`, it edits the comment to `<!-- pr-conflicts -->` and `No conflicts with other open PRs.` A PR that never conflicted gets no comment.
- Skips the comment step for a PR event from a fork (its token is read-only) and writes the result to the job summary instead.
- The job fails only on a script or API error, never because of a conflict.

**Merge queue (optional):**

- `ci.yml` adds `merge_group:` to its triggers. Without it, a queued PR waits forever for `check` (job-alerts lesson, 2026-W50).
- `docs/github/ruleset-merge-queue.json`: a second ruleset on the default branch with one `merge_queue` rule (`merge_method: MERGE`, `grouping_strategy: ALLGREEN`, `max_entries_to_build: 5`, `min_entries_to_merge: 1`, `max_entries_to_merge: 5`, `min_entries_to_merge_wait_minutes: 5`, `check_response_timeout_minutes: 15`). It sits beside `ruleset-main.json`, so a project that cannot use a queue skips the file and changes nothing.
- GitHub offers a merge queue only for repos owned by an organization (public, or private on Enterprise Cloud). `sam-bush-projects/ai-bootstrap` is public and org-owned, so it qualifies.
- A human applies it. With the queue on, a human adds a PR to the queue instead of merging it; agents still never merge or queue.

## Acceptance criteria

- **AC-1:** Given a temp SHA-256 git repo (made with `cleanEnv()`) with `origin/main` and branches `head`, `pr/1` (edits the same line of `docs/specs/README.md` as `head`) and `pr/2` (edits another file), when `pr-conflicts.mjs --head head pr/1 pr/2` runs, then stdout has `pr-conflicts: HEAD conflicts with pr/1 in docs/specs/README.md` and `pr-conflicts: 1 of 2 open PRs conflict with HEAD`, it exits 1, and `git status --porcelain` and `git for-each-ref` are unchanged. With `pr/2` only, it prints `pr-conflicts: no conflicts with 1 open PRs` and exits 0. — `packages/harness/test/pr-conflicts.test.ts`
- **AC-2:** Given the same repo, when a ref is already in `head`, it is skipped and not counted; when a ref conflicts with `origin/main`, stdout has `conflicts with origin/main (GitHub shows it), skipped` and it is not counted; with no refs it prints `pr-conflicts: no open PRs to check` and exits 0; with an unknown ref it prints one `pr-conflicts:` line on stderr and exits 2. — `pr-conflicts.test.ts`
- **AC-3:** Given the docs, when the test reads them, then `open-pr` step 7 and step 11 list open PRs with `gh api`, fetch `refs/pull/<n>/head`, and run `pnpm pr:conflicts` after `git merge --no-edit origin/main` and before `git push origin <branch>`; step 7 says a conflict goes under Risks and does not stop the push; `package.json` has the `pr:conflicts` script; `AGENTS.md` Commands and Architecture map name `scripts/pr-conflicts.mjs`. — `packages/harness/test/cross-pr-conflicts.test.ts`
- **AC-4:** Given a temp repo with refs `pr/1` and `pr/2` that conflict in `a.md`, `pr/3` that merges cleanly with both, and `pr/4` that conflicts with `origin/main`, when `pr-conflicts.mjs --all --json pr/1 pr/2 pr/3 pr/4` runs, then it exits 0 and prints JSON whose `mainConflicts` is `["pr/4"]` and whose `comments` has keys `pr/1` and `pr/2` only; each body starts with `<!-- pr-conflicts -->` and has a table row naming the other PR and `a.md`. A path containing `|` is escaped in the cell. — `pr-conflicts.test.ts`
- **AC-5:** Given `.github/workflows/pr-conflicts.yml`, when the test parses it, then it triggers on `pull_request` with the five types above, has `concurrency` group `pr-conflicts` with `queue: max` and no `cancel-in-progress`, permissions `contents: read` and `pull-requests: write` only, `timeout-minutes: 5`, checks out the default branch with `actions/checkout@v7` and `fetch-depth: 0`, runs `scripts/pr-conflicts.mjs --all --json`, skips its comment step for fork PRs, and runs no `pnpm` or `npm` command. It is not in the `required_status_checks` of `docs/github/ruleset-main.json`. — `cross-pr-conflicts.test.ts`
- **AC-6 (live procedure):** In `sam-bush-projects/ai-bootstrap`, after slice 2 merges: open two scratch PRs from `origin/main` that each change the same line of a scratch file (`docs/scratch-conflict.md`, added by both), and a third that changes another file. Expected: the `pr-conflicts` run on the second PR finishes green; both conflicting PRs have one comment starting `<!-- pr-conflicts -->` naming each other and the file; the third has no comment. Close the first PR: the next run edits the second PR's comment to `No conflicts with other open PRs.` Close all three and delete their branches. Results recorded below.
- **AC-7:** Given `ci.yml` and `docs/github/ruleset-merge-queue.json`, when the test reads them, then `ci.yml` triggers on `pull_request`, `push` to `main` and `merge_group`; the ruleset targets `~DEFAULT_BRANCH`, has no bypass actors and exactly one rule, `merge_queue`, with the parameters above; `docs/setup.md` has an optional row with the apply command; `AGENTS.md` Pull requests names the file and says only org-owned repos can use it. — `cross-pr-conflicts.test.ts`
- **AC-8 (live procedure, only if the maintainer turns the queue on):** Apply the ruleset (see Human-only steps). Queue two scratch PRs that each pass `check` alone, where the second removes a function the first calls. Expected: the queue runs `check` on `main` + both, the second is removed from the queue with a failed `check`, and `main` stays green. Results recorded below, or `not run: queue left off`.
- **AC-9:** Given the two shell steps of `.github/workflows/pr-conflicts.yml`, run by the test with stubs for `gh`, `git`, `node` and `sleep`, when the fetch of one open PR's ref fails once, then that PR is checked; when it fails three times, then the step exits 0, passes the other PRs to `scripts/pr-conflicts.mjs`, names the PR in the job summary, and the comment step makes no write for it. A PR in `mainConflicts` gets no comment write either. — `cross-pr-conflicts.test.ts`

## Slices

| #   | ACs              | What ships                                                                                                                                        | Est. core lines |
| --- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3 | Walking skeleton: `pnpm pr:conflicts` compares this branch with every open PR, and `open-pr` runs it before every push.                           | 300             |
| 2   | AC-4, AC-5, AC-6 | Pairwise CI check: `--all --json`, the `pr-conflicts` workflow keeping one comment per conflicting PR, and its live check.                        | 320             |
| 3   | AC-7, AC-8       | Merge queue readiness: the `merge_group` trigger, the optional queue ruleset file, its setup row, and the live check if turned on.                | 80              |
| 4   | AC-9             | AC-5 as changed on 2026-12-30: `pr-conflicts` runs wait instead of cancelling each other. A PR whose ref isn't there yet no longer fails the run. | 60              |

## Open questions

- Which options to take? → default: all three, in this order. The local check (3) and the CI check (1) share one script and catch the conflict while both PRs are in review. The merge queue (2) only acts at merge time, but it also catches two clean-merging PRs that break tests together, which neither check can. Slice 3 is ready either way; turning the queue on is the maintainer's choice.
- Should a conflict stop the push in `open-pr`? → default: no. Most conflicts are shared-table rows that the second PR to merge resolves in minutes; stopping would stall parallel threads. It is reported under Risks and in the hand-over.
- Should the CI check go red on a conflict? → default: no. A red check makes `open-pr` step 10 treat it as a CI failure and spend fix rounds on something only the merge order fixes. The comment carries the signal.
- Add the AI review of the combined diff (option 1, semantic collisions)? → default: not now. Revisit if a retro finds two clean-merging PRs that broke `main` together and no merge queue is on.
- Land the spec alone first, as merge-main-before-push did? → default: yes. The spec is about 150 core lines, so slice 1 with it would pass the 400-line target.
- Comment on a PR that never conflicted? → default: no, to keep PRs quiet. Only a PR that had a conflict comment gets the "No conflicts" edit.

## Decisions

Product-owner decisions, dated.

- 2026-12-17: Approved as written, with all three slices and every open question's default: all three options in the order shown; a conflict never stops the push; the CI check stays green and comments instead; no AI review of the combined diff for now; the spec lands alone first; only a PR that had a conflict comment gets the "No conflicts" edit. The merge queue ruleset ships in slice 3 but stays off until the maintainer applies it.
- 2026-12-30: Approved by Sam (decision card in the project thread). AC-5 changes from `cancel-in-progress: true` to `queue: max`, and slice 4 and AC-9 are new. The runs cancelled each other across PRs, so a green PR could carry a cancelled check that nothing replaced, and `pnpm pr:queue` refused it until a re-run (4 of this repo's last 100 runs were cancelled). A run also failed when GitHub had not made a new PR's ref yet (seen in the template). Ported from ai-bootstrap PR 148.

  | Option                                        | Basis          | Evidence                                                                                                                                         | Source                                                                                                                                                                                                                                                                 |
  | --------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | **One group with `queue: max` (recommended)** | practice, data | Up to 100 runs wait in order and none is cancelled. Runs take at most about 45 seconds, so the wait is short.                                    | [GitHub docs](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax), `gh api 'repos/{owner}/{repo}/actions/workflows/pr-conflicts.yml/runs?per_page=100' --jq '.workflow_runs[] \| [.conclusion, .run_started_at, .updated_at] \| @tsv'` |
  | One group per PR, cancel in progress          | judgment       | Rejected. A newer run of the same PR replaces its cancelled one. But two PRs' runs can then write comments at the same time, and post one twice. |                                                                                                                                                                                                                                                                        |
  | `pnpm pr:queue` ignores a cancelled advisory  | judgment       | Rejected. Leaves the red mark on the PR, and weakens a guardrail that every copy of the template has.                                            |                                                                                                                                                                                                                                                                        |

## Dependencies

- merge-main-before-push (`open-pr` step 7 and step 11 merge `main` before the check runs).
- pr-loop (`ruleset-main.json`, `docs/setup.md`, the Pull requests section).
- git 2.38 or later wherever the script runs (`ubuntu-latest` and the maintainer's VM have newer).

## Live procedure results

Filled in after merge.

- AC-6: pending.
- AC-8: pending. The queue is on in `sam-bush-projects/ai-bootstrap`, as a `merge_queue` rule inside the `main` ruleset (squash merges, 60-minute check timeout), not from `ruleset-merge-queue.json`. Seen 2026-12-22: PRs queued before `ci.yml` had `merge_group` got no `check` run; PR 65, which adds the trigger, then passed `check` in the queue (https://github.com/sam-bush-projects/ai-bootstrap/actions/runs/51192787112) and merged. The two-PR test has not been run.

## Human-only steps

- Merge queue, optional, after slice 3 merges, only where the queue is off. It is already on in `sam-bush-projects/ai-bootstrap` (see Live procedure results), so skip this there:

  ```sh
  gh api -X POST repos/{owner}/{repo}/rulesets --input docs/github/ruleset-merge-queue.json
  ```

  Verify: `gh api repos/{owner}/{repo}/rulesets --jq '.[].name'` lists `merge-queue`. To turn it off, `gh api -X DELETE repos/{owner}/{repo}/rulesets/<id>`.
