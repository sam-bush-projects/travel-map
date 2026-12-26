---
status: approved # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
evidence-date: 2026-12-25
---

# review-verdicts: security review for sensitive changes, and no agent queues a PR without a passing verdict

## Problem

The in-session `reviewer` checks a change against its spec. Nothing looks for security holes, although agents change workflows, hooks and, in projects, sign-in and API routes. The verdicts we do get can also be missed: a "changes requested" from the GitHub reviewer leaves its check green, and nothing notices a PR with no in-session verdict.

Evidence, from the review evaluation of 2026-12-25:

- job-alerts PR 138 merged after its GitHub review asked for changes, because that check ended green. `ai-review.yml` here has the same gap: no step reads the verdict. It is opt-in here; in job-alerts the review runs on every PR.
- job-alerts PRs 72, 102, 103, 134 and 135 record no in-session review. The `review-gate` hook can't catch this in a claude.ai project thread, which doesn't apply `.claude/settings.json` (`.claude/rules/guardrails.md`).
- The job-alerts watch routes had no rate limit. Three GitHub reviews passed them before CodeQL flagged it.

## Scope

**In:**

- `/security-review`, Claude Code's built-in review, as an `open-pr` step before the push, only when the change touches a sensitive path.
- `.github/security-paths.txt`: the list of sensitive paths, which each project adapts.
- `pnpm review:verdicts`: says whether a change needs the security review, and checks the verdicts in a PR description.
- A rate-limit check in the `reviewer` agent, because `/security-review` leaves rate limits out (see Behaviour).
- A `review-verdicts` check on every PR that is red when a verdict is missing or not passing.
- `ai-review.yml` fails when its review blocks or is incomplete.

**Out:** (each item says where it goes instead)

- Running `/security-review` on every PR, or in CI → not planned: it uses more of the maintainer's plan.
- Proving that a review really ran, or covers the last commit → not planned. The verdict line is the agent's own claim. In local sessions `review-gate` ties the review to the pushed content.
- Dependency alerts and CodeQL → repository settings, not part of this spec.
- `ai-review.yml` and `pr-conflicts.yml` comment as the same bot, and `--edit-last` can overwrite the other's comment → its own fix. This spec doesn't read the verdict from a comment.
- job-alerts and Portfolio → one port per repo through `template-sync`, after each slice merges.

## Behaviour

### Sensitive paths

`.github/security-paths.txt` has one glob per line; blank lines and `#` comments are ignored. Markdown and test files (`*.test.*`, `*.spec.*`) never count, because `/security-review` reports nothing in them. Under `.github/` and `.claude/` a test-like name does count: GitHub runs `.github/workflows/x.test.yml` like any other workflow. The template ships these groups, all active, so a copied project is covered before anyone edits the file:

| Group            | Paths                                                                                                 | In this repo today |
| ---------------- | ----------------------------------------------------------------------------------------------------- | ------------------ |
| Workflows        | `.github/workflows/**`, `.github/actions/**`, `docs/github/**`, `.github/security-paths.txt`          | yes                |
| Package files    | `**/package.json`, `**/.npmrc`, `pnpm-workspace.yaml`                                                 | yes                |
| Agent guardrails | `.claude/hooks/**`, `.claude/settings*.json`, `.mcp.json`, `scripts/**`                               | yes                |
| Sign-in          | `**/auth/**`                                                                                          | no                 |
| API routes       | `**/api/**`, `**/routes/**`                                                                           | no                 |
| Outbound fetches | `**/fetch/**`                                                                                         | no                 |
| Deploy           | `**/deploy/**`, `**/k8s/**`, `**/nginx/**`, `**/Dockerfile*`, `**/*compose*.yml`, `**/*compose*.yaml` | no                 |

A project adds its own paths, for example the folder of its page fetcher, as a step of the `README.md` copy instructions. `add-package` also asks whether a new package needs a line.

### `pnpm review:verdicts [--base <ref>]`

- Compares the committed branch with its merge base (default base `origin/main`). A renamed file counts under both names.
- Prints `review-verdicts: security review required: <paths>` or `review-verdicts: security review not needed`, and exits 0.
- Uses the patterns of the base and of the branch together, so a PR can't drop a pattern to avoid its own review.
- A missing or empty list on the branch, or a bad base, is one `review-verdicts:` line on stderr and exit 2.
- With `--check`, it also reads the PR description from the `PR_BODY` environment variable (slice 2).

### The security review step

`open-pr` runs it after main is merged in and before every push, first push and fixes alike:

1. Run `pnpm review:verdicts`. If the review is not needed, write that in the PR description and go on.
2. If it is required, run `/security-review` from the main session. If `origin/HEAD` is not set, as in a cloud clone, run `git remote set-head origin main` first: the review diffs against it.
3. A HIGH or MEDIUM finding stops the push. Fix it and review again, within the 2 review rounds, or ask the human. Only the human can accept a finding or call it a false alarm.
4. After a later fix, run it again only if that fix changed a sensitive path.

`/security-review` leaves out rate limits and denial of service, so it would not have caught the job-alerts miss above. The `reviewer` agent therefore gets one more check: a new public route, or one that sends email or signs someone in, with no rate limit is a blocking finding. So is a per-IP limit that counts single IPv6 addresses.

### Verdict lines in the PR description

Under **Commands run**, exactly one of each line, starting with a fixed word:

```markdown
- Reviewer (in session): pass, round 1 of 2
- Security review: pass
```

| Line                     | Accepted                                                                                                        |
| ------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `Reviewer (in session):` | `pass`, or `not run: <reason>` when every changed file is Markdown under `docs/`                                |
| `Security review:`       | `pass`; `accepted by <name>: <finding>` when the human accepted it; `not needed` when no sensitive path changed |

Anything else, `blocked` and the template's unfilled placeholder included, fails.

### The `review-verdicts` check

A workflow runs `pnpm review:verdicts --check` when a PR is opened, edited, pushed to, reopened or marked ready. It uses no secrets and no AI model. It skips drafts, forks and Dependabot PRs. A failure prints one line per problem, and editing the description runs it again.

It is not a required check. `pnpm pr:queue` already refuses a PR with any red or running check, so an agent can't queue it, while the human can still merge it.

`pnpm pr:queue` changes in two ways. Before slice 2, an old red run on the same commit blocked a PR even after a newer run was green, so a corrected description never helped. A finished run no longer counts when a newer run of the same check by the same app ended in `success`. A newer `skipped` run doesn't clear a red one: adding any label to a PR starts a skipped `ai-review`.

A `review-verdicts` check that only skipped is not a pass. A draft that is pushed to and marked ready within seconds can end up with only a skipped run on its new commit, so its verdict lines were never checked. When the commit has `review-verdicts` runs and none is `success`, `pnpm pr:queue` refuses the PR and says to edit the description, which starts a new run. Dependabot PRs are exempt, because the check always skips them. This is an exception to condition 4 of `agent-queue`, where a `skipped` check passes; that still holds for every other check. A commit with no `review-verdicts` run at all is not refused: a copied project may not have the workflow.

### `ai-review.yml`

The reviewer still posts its comment. It also returns a verdict through the action's structured output: `pass`, `blocked` or `partial`. A last step fails the job unless the verdict is `pass`; no verdict fails too. The review stays opt-in and is still not a required check.

## Acceptance criteria

- **AC-1:** Given a temp repo with a `.github/security-paths.txt`, when `pnpm review:verdicts` runs on a branch that changes a listed path, or renames a file out of one, then it prints `review-verdicts: security review required: <paths>` and exits 0; when the branch changes only other files, Markdown or tests, then it prints `review-verdicts: security review not needed` and exits 0. — `packages/harness/test/review-verdicts.test.ts`
- **AC-2:** Given a branch that removes a pattern and changes a file only that pattern matches, when the script runs, then the review is still required; given a missing list, a list with only comments, or an unknown base, then it exits 2 with one `review-verdicts:` line on stderr. — same file
- **AC-3:** Given the repo's own list, when a table of sample paths is matched, then `.github/workflows/ci.yml`, `.github/workflows/x.test.yml`, `.claude/hooks/merge-guard.mjs`, `scripts/pr-queue.mjs`, `apps/api/src/server.ts`, `app/api/.well-known/route.ts`, `src/auth/login.ts`, `deploy/k8s/web.yaml` and `Dockerfile` are sensitive, and `docs/specs/README.md`, `packages/harness/src/specs.ts` and `src/auth/login.test.ts` are not. — same file
- **AC-4:** Given `open-pr`, the PR template, `reviewer`, `README.md` and `add-package`, when the test reads them, then `open-pr` runs `pnpm review:verdicts` and `/security-review` after merging main and before each `git push`, stops on HIGH and MEDIUM findings and lets only the human accept one; the template and `open-pr`'s body have a `Security review:` line; `reviewer` has the rate-limit check; and the README copy steps and `add-package` name the list. — same file
- **AC-5 (live procedure):** Given a scratch branch with a workflow that puts a PR title straight into a `run:` script, when an agent follows `open-pr`, then `/security-review` runs, the finding is reported and nothing is pushed. — results recorded below after merge.
- **AC-6:** Given `PR_BODY` with both lines passing, when `pnpm review:verdicts --check` runs, then it exits 0; given a missing line, a repeated line, an unfilled placeholder, `blocked`, or `not run: <reason>` on a change that isn't only Markdown under `docs/`, then it exits 1 with one line per problem. — same file
- **AC-7:** Given a change to a sensitive path, when the description says `Security review: not needed`, then the check exits 1 and names the paths; `pass` and `accepted by <name>: <finding>` exit 0, and `accepted by` with no name or finding exits 1. — same file
- **AC-8:** Given `review-verdicts.yml`, when the test reads it, then it runs on the five PR events, has only `contents: read`, uses no secret, passes the description only through `env`, and skips drafts, forks and Dependabot. — same file
- **AC-9:** Given a commit with a red run and a newer `success` run of the same check and app, when `pnpm pr:queue` runs, then the red run doesn't block; when the newer run is `skipped`, is red or has not finished, or belongs to another app, then the PR is not queued. — `packages/harness/test/pr-queue.test.ts`
- **AC-10 (live procedure):** Given an open PR, when its `Reviewer (in session)` line is removed, then the `review-verdicts` check goes red and `pnpm pr:queue <n>` prints `not queued`; when the line is put back, then the check goes green on the same commit and no longer blocks. — results recorded below after merge.
- **AC-11:** Given `ai-review.yml`, when the test reads it, then `claude_args` has a `--json-schema` whose `verdict` is `pass`, `blocked` or `partial`, and a later step gets the output only through `env`; when that step's script runs with `pass`, it exits 0, and with `blocked`, `partial`, an empty value or invalid JSON, it exits 1. — `packages/harness/test/review-verdicts.test.ts`
- **AC-12:** Given `reviewer.md`'s In CI section, when the test reads it, then it says to return `blocked` if there is any blocking finding and `partial` if the review is incomplete. — same file
- **AC-13 (live procedure):** Given a PR whose diff breaks a criterion of its spec, when a human adds the `ai-review` label, then the review comment lists the blocking finding and the `ai-review` check is red. — results recorded below after merge.
- **AC-14:** Given a PR not opened by Dependabot whose head commit has `review-verdicts` runs, when none of them is `success`, then `pnpm pr:queue` prints `not queued` and names the check; when one is `success` and nothing else blocks, or the PR is Dependabot's, then a `skipped` run doesn't block. — `packages/harness/test/pr-queue.test.ts`

## Slices

| #   | ACs                           | What ships                                                                                                                                                      | Est. core lines |
| --- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5  | Walking skeleton: the path list, `pnpm review:verdicts`, the `/security-review` step before the push, its line in the PR description, and the rate-limit check. | 350             |
| 2   | AC-6, AC-7, AC-8, AC-9, AC-10 | The `review-verdicts` check: a PR without passing verdicts is red, and an agent can't queue it.                                                                 | 390             |
| 3   | AC-11, AC-12, AC-13           | A blocking GitHub review fails the `ai-review` check.                                                                                                           | 150             |
| 4   | AC-14                         | `pnpm pr:queue` refuses a PR whose `review-verdicts` check only skipped, except Dependabot's.                                                                   | 60              |

One spec, because every slice serves one rule: a review that is missing or blocking stops an agent from shipping the PR. Slice 1 is useful alone. Slice 2 needs it; slice 3 needs only slice 2's change to `pnpm pr:queue`, so that a second review can clear a red one.

## Open questions

- **How much of this repo counts as sensitive.** → default: A.

  | Option                                    | Basis          | Evidence                                                                                                                                                  | Source                                                                       |
  | ----------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
  | **A. Include `scripts/**` (recommended)** | data, judgment | 16 of the last 40 merged PRs would have needed the review. Workflows run some of these scripts with a token, and `pr-queue.mjs` runs outside the sandbox. | `gh api repos/{owner}/{repo}/pulls/<n>/files`, `.claude/rules/guardrails.md` |
  | B. Leave `scripts/**` out                 | data           | 11 of the same 40, so less usage, but a hole in a script that holds a token gets no security review.                                                      | same command                                                                 |

- **Who does the security review.** → default: A.

  | Option                                                             | Basis    | Evidence                                                                                                                                          | Source                                            |
  | ------------------------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
  | **A. `/security-review`, plus the rate-limit check (recommended)** | practice | Built in, nothing to maintain, and documented as the on-demand security pass for a branch. It leaves out rate limits, so `reviewer` covers those. | https://code.claude.com/docs/en/security-guidance |
  | B. Our own `security-reviewer` agent                               | judgment | One report format and our own rules, but a security prompt to write and keep up to date in three repos.                                           |                                                   |

- **Whether `review-verdicts` is a required check.** → default: A.

  | Option                            | Basis    | Evidence                                                                                                                    | Source                                  |
  | --------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
  | **A. Not required (recommended)** | data     | `pnpm pr:queue` refuses any red check, so agents are stopped, and the human can still merge an urgent fix. No setup needed. | `scripts/pr-queue.mjs` (`checkReasons`) |
  | B. Required in the `main` ruleset | judgment | Also stops the human, and needs a ruleset change in each repo.                                                              |                                         |

## Decisions

Product-owner decisions, dated.

- 2026-12-25: Sam asked for `/security-review` on sensitive changes only, for a blocking GitHub review to fail its check, and for the in-session verdict to be required in the PR description. This changes `ai-review` in `pr-loop` from never blocking to red on a blocking review. It stays opt-in and not required.
- 2026-12-25: Sam approved the spec as written, with every open question at its default: `scripts/**` counts as sensitive, the built-in `/security-review` plus a rate-limit check in `reviewer`, and `review-verdicts` is not a required check.
- 2026-12-25: Sam approved the slice 1 plan, and one fix to this spec: a test-like file name under `.github/` or `.claude/` still counts as sensitive.
- 2026-12-26: Sam approved a spec change on a decision card, the same as the template's. `**/package.json`, `**/.npmrc` and `pnpm-workspace.yaml` join the sensitive list, because they decide which install scripts and commands run, some of them outside the sandbox. `pnpm pr:queue` refuses a PR whose `review-verdicts` check only skipped, except Dependabot's (AC-14, slice 4).

## Dependencies

`pr-loop`, `pre-push-review` and `agent-queue`, all merged.

## Live procedure results

Filled in after merge for AC-5 and AC-13: date, command, result, link.

- AC-10, 2026-12-26: pass, on slice 4's own open PR ([#13](https://github.com/sam-bush-projects/travel-map/pull/13)), commit `8dcfdec`. With the `Reviewer (in session)` line removed, the check went red ([run](https://github.com/sam-bush-projects/travel-map/actions/runs/51927659490)) and `pnpm pr:queue 13` printed `not queued: check "review-verdicts" finished as failure`. With the line back, a new run on the same commit was green ([run](https://github.com/sam-bush-projects/travel-map/actions/runs/51927756534)), and the command no longer named that check.
