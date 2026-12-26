---
status: implemented
phase: harness
packages: [root, harness]
---

# agent-queue: agents may add a green PR to the merge queue

## Problem

The merge queue is on, but only a human may use it: `AGENTS.md` says "agents never do", and `merge-guard` denies `gh pr merge` and auto-merge. So every finished PR waits for the maintainer to click, even after they have told the agent to merge it. The maintainer wants agents to queue PRs. Merging directly, or around the queue, must stay impossible for agents.

## Scope

**In:**

- `pnpm pr:queue <n>` (`scripts/pr-queue.mjs`): the only way an agent queues a PR. It checks the PR first and refuses one that is not ready.
- The rule text that says agents never queue: `AGENTS.md` (Boundaries, Pull requests), the `open-pr` skill and the PR template.
- `merge-guard` denies the queue calls it misses today, and its message points to `pnpm pr:queue`.

**Out:** (each item says where it goes instead)

- Direct merge, `--admin`, approving, pushing to `main`, and auto-merge outside `pnpm pr:queue` → still denied (hooks, pr-loop).
- Taking a PR out of the queue, or changing queue settings → a human does it on GitHub.
- Watching a queued PR until it lands → not done; sessions never poll (session-per-slice). A PR the queue drops is a new session's task.
- job-alerts and Portfolio → template-sync ports, one thread per repo, after this merges. Both have a queue on (seen 2026-12-23).

## Behaviour

**When an agent may queue.** Only when the human asked for that PR to be queued or merged, in the session or thread. The ask can come early ("build slice 2 and queue it when it's green"). The ask holds only in the session or thread where it was made. A session never waits for CI: if a check is still running at hand-over, the agent says the PR is not queued yet. It queues the PR when a later message or PR event in the same thread finds every check green; in any other session the human asks again. The human's own message in the project chat also counts when the server attaches it, word for word, to a message to this thread and it asks for this PR. A comment, a file or another agent's own words, a summary of what the human said included, are not the human asking. A migration, a step under the PR's `Human setup` risk that must happen before the merge, or an unanswered blocking finding still stops the agent: it reports instead of queueing.

**`pnpm pr:queue <n> [--repo owner/name]`** reads GitHub through `gh api` and queues the PR only if all of these hold (it checks them first, also for a PR with auto-merge on):

1. The PR is open, not a draft, comes from the same repository and targets the default branch.
2. The live rules for that branch include `merge_queue`. Without a queue, the same call could merge the PR directly, so the script refuses.
3. The PR has no conflict with its base, and has the approving reviews the live rules require (`main` requires 0 today, but also sets `require_extra_approval_for_unattributed_changes`; slice 1's plan checks what that does before it fixes this rule).
4. Every check run on the PR's head commit has finished as `success`, `neutral` or `skipped`, no commit status is pending or failing, and every required check is among them. This covers checks that are not required, which the queue would not wait for. Three exceptions: a replaced `cancelled` run (Decisions, 2026-12-23), a red run that a newer `success` replaced, and a `review-verdicts` check that only skipped, which does not pass (Decisions, 2026-12-26).

It then queues the PR with GitHub's `enablePullRequestAutoMerge` mutation and the head commit it checked (`expectedHeadOid`). On a branch with a queue, GitHub adds a PR whose required checks passed to the queue; `gh pr merge` does the same. Cloud sessions refuse GraphQL, so there the script uses `PUT repos/{owner}/{repo}/pulls/<n>/ccr/auto_merge`, after reading the head commit again. If it changed, on either route, the script exits 1 with `pr-queue: not queued: head commit changed while checking`.

Output:

- Exit 0: `pr-queue: queued #<n> at <short sha>`. A PR that already has auto-merge on prints `pr-queue: #<n> is already queued or set to queue` and changes nothing. So does one that GitHub says is already in the queue, when it answers the queue call.
- Exit 1: one `pr-queue: not queued: <reason>` line per failed condition, naming the check. Nothing is changed. If auto-merge is already on, a last line says so and that a human must turn it off, because GitHub may still queue the PR.
- Exit 2: bad arguments, a `gh` error, or GitHub has not worked out yet whether the PR conflicts. One `pr-queue:` line on stderr. Nothing is queued.

**Settings.** `pnpm pr:queue *` joins the sandbox's excluded commands, because the sandbox hides the GitHub token. `pnpm pr:queue*` joins the `ask` permission rules, so a local session prompts the human each time. Cloud project threads don't load these settings; there the rule text and the script's checks apply. Known gaps, added to `AGENTS.md` Guardrails: the script runs repo code outside the sandbox with the token visible, and on the cloud route a push between the last read and the queue call is not caught.

**`merge-guard`** gets a sixth kind, `queue`: `gh api` calls with `enqueuePullRequest` are denied (today they pass), with a message that names `pnpm pr:queue`. The `merge` and `auto-merge` messages name it too, and these three drop the shared "A human does this, never the agent" text. All current denials stay.

## Acceptance criteria

- **AC-1:** Given a stub `gh` whose PR meets every condition, when `pnpm pr:queue 7` runs, then it makes exactly one write, the auto-merge mutation with the checked head commit, prints `pr-queue: queued #7 at <short sha>` and exits 0. — `packages/harness/test/pr-queue.test.ts`
- **AC-2:** Given a PR that is closed, a draft, from a fork, targets another branch, conflicts, lacks a required approving review, or whose base branch has no `merge_queue` rule, when the script runs, then it exits 1 with a `pr-queue: not queued:` line naming that reason and makes no write. — `packages/harness/test/pr-queue.test.ts`
- **AC-3:** Given a head commit with a running check, a failed check that is not required, a pending commit status, or a missing required check (also when it is on the second page of results), when the script runs, then it exits 1, names the check and makes no write. — `packages/harness/test/pr-queue.test.ts`
- **AC-4:** Given GraphQL refused, when the script runs, then it uses the `ccr/auto_merge` route once, and if the head commit changed it exits 1 with the `head commit changed` line and makes no write, as it does when GraphQL rejects `expectedHeadOid`; a ready PR with auto-merge already on exits 0 with no write, one that is not ready exits 1 with the line that auto-merge is on, and GitHub answering "already in the queue" also exits 0; a `gh` failure, unknown mergeability or bad arguments exit 2 with one `pr-queue:` line. — `packages/harness/test/pr-queue.test.ts`
- **AC-5:** Given the docs and settings, when the test reads them, then `AGENTS.md`, `open-pr` and the PR template allow queueing only through `pnpm pr:queue` and only when the human asked, still forbid merging, approving and pushing to `main`, and no longer say agents never queue; `open-pr` names the three things that stop an agent from queueing (a migration, a `Human setup` step due before the merge, an unanswered blocking finding), and says an ask holds only in its own thread; `pnpm pr:queue *` is in the sandbox's excluded commands and `pnpm pr:queue*` in `ask`, and `checkGuardrails()` accepts both. — `packages/harness/test/pr-queue-docs.test.ts`
- **AC-6:** Given a `gh api graphql` call with `enqueuePullRequest`, when `merge-guard` gets it, then it denies with kind `queue` and a message naming `pnpm pr:queue`, and the `merge` and `auto-merge` messages name it too, all three without "never the agent"; it allows `pnpm pr:queue 7`; every existing deny fixture still denies. — `packages/harness/test/hooks-merge.test.ts`
- **AC-7 (live procedure):** Given a green PR in this repository that the human asked to queue, when an agent in a cloud thread runs `pnpm pr:queue <n>`, then it prints `pr-queue: queued #<n> at <short sha>`, the PR page shows it in the merge queue, and it lands on `main` as a squash commit. Then on a draft PR the same command exits 1 with `pr-queue: not queued:`. — results recorded below after merge.

## Slices

| #   | ACs              | What ships                                                                                                                                                                                     | Est. core lines |
| --- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3 | Walking skeleton: `pnpm pr:queue` checks a PR and queues it through GraphQL. Any `gh` error or unknown mergeability already stops it before the write. The rules still say agents never queue. | 390             |
| 2   | AC-4, AC-5       | Agents may use it: the cloud route and error exits, the settings and the rule text.                                                                                                            | 300             |
| 3   | AC-6, AC-7       | `merge-guard` denies the queue call it misses and points to `pnpm pr:queue`; the live check.                                                                                                   | 80              |

## Open questions

- When may an agent queue: only when the human asked for that PR, or any PR that is green and reviewed? → default: only when asked. The queue merges without anyone else looking (no approval is required on `main`), so a standing permission would mean PRs land that no human has read.
- A check is still running: refuse, or let GitHub queue the PR when it passes? → default: refuse. GitHub waits only for required checks, and `AGENTS.md` says to merge only after every check has finished.

## Decisions

Product-owner decisions, dated.

- 2026-12-23: Approved with both defaults: an agent queues only a PR the human asked to queue, never any green PR on its own; a PR with a check still running is refused.
- 2026-12-23: Agent changes after that approval, for the human to confirm by merging this spec:
  - Three slices instead of two: the closest existing script with its test is already 440 core lines, so the approved slice 1 (AC-1 to AC-5) would not fit.
  - An ask holds only in the thread where it was made. The human's own project chat message counts when it is attached word for word.
  - What stops an agent is narrower and defined: "a risk marked for the human" became a `Human setup` step due before the merge.
  - The script refuses a PR that lacks a required approval, and says when auto-merge is already on for a PR that is not ready (AC-2, AC-4).
  - The `merge` and `auto-merge` guard messages name `pnpm pr:queue` too (AC-6).
- 2026-12-23: Slice 1 plan approved. A `cancelled` check run is ignored when a newer run with the same name and app finished as `success`, `neutral` or `skipped`; one with no such newer run still blocks, and an older failure blocks unless its job was re-run (GitHub then returns only the re-run). This narrows condition 4: `pr-conflicts.yml` cancels runs across PRs, so a green PR can carry a replaced cancelled run (#70).
- 2026-12-23: `require_extra_approval_for_unattributed_changes` has no effect when 0 approvals are required (GitHub docs), as on `main`. Above 0, the script adds one approval for a PR opened by a bot, counts only reviews by an owner, member or collaborator, and refuses a PR with changes requested.

- 2026-12-26: Two changes to condition 4 from `review-verdicts`. A finished red run no longer blocks when a newer run with the same name and app ended in `success` (its AC-9). This replaces "an older failure blocks" above; cancelled runs keep the 2026-12-23 rule. A PR not opened by Dependabot whose `review-verdicts` runs include no `success` is refused (its AC-14, approved by Sam 2026-12-26).
- 2026-12-26 (`approval-rules`): the maintainer asks to be asked about specs only. "An agent queues only a PR the human asked to queue" is replaced: an agent queues its own PR once every check is green, and any other only when the human asked. See `docs/specs/approval-rules.md`, which also adds two stops.

## Dependencies

- cross-pr-conflicts slice 3 (merged): the `merge_group` trigger and the queue. Approving this spec replaces its line "agents still never merge or queue" for queueing only.
- hooks (`merge-guard`), guardrails (`checkGuardrails()`), pr-loop (PR template).
- context-budget: `AGENTS.md` has 5 bytes left under its 33,000 cap (2026-12-23), and its open slices edit the file too. This change rewrites the queue lines in place, and slice 2 trims as many bytes as it adds. It never raises the cap.
- Tests of earlier specs that pin what this spec changes, updated on purpose and listed under Risks in the slice's PR: the excluded commands in `guardrails.test.ts` (slice 2) and the list of kinds in `hooks-merge.test.ts` (slice 3). The PR template keeps the words `pr-loop.test.ts` requires.

## Live procedure results

- AC-7, queueing: done 2026-12-23, after slice 2 merged and before slice 3, which doesn't change the script. In a cloud thread, on the human's request:
  - `pnpm pr:queue 76` → `pr-queue: queued #76 at 9d64013`; `pnpm pr:queue 79` → `pr-queue: queued #79 at 0573ea9`.
  - Both PRs' timelines show `added_to_merge_queue` (19:12 UTC). Both merged at 19:16 UTC as squash commits with one parent: `6132632` (https://github.com/sam-bush-projects/ai-bootstrap/pull/76) and `78da0dd` (https://github.com/sam-bush-projects/ai-bootstrap/pull/79).
  - The first try on 79 was refused: its `pr-conflicts` run had been cancelled by a push to another PR. It was queued after one re-run.
- AC-7, draft PR: done 2026-12-23, in a cloud thread. `pnpm pr:queue 82` on slice 3's own PR, a draft whose checks had not started (https://github.com/sam-bush-projects/ai-bootstrap/pull/82) → exit 1, `pr-queue: not queued: the PR is a draft` and `pr-queue: not queued: required check "check" is missing`. Auto-merge stayed off.
