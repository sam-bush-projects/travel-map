---
status: approved
phase: harness
packages: [root, harness]
---

# pr-loop: PR template, AI reviewer, CODEOWNERS, ruleset steps

Covers harness Layer 9.

## Problem

Agents open PRs, CI runs `pnpm check`, and a human merges. Today the PR body lives only in the `open-pr` skill, nothing reviews a PR against its spec except a human, and `main` has no rules: a push or a merge past a red check is possible. This layer closes the loop: a template every PR follows, an AI reviewer that checks the PR against its spec, automatic review requests, and the exact steps for the maintainer to protect `main`.

## Scope

**In:**

- `.github/pull_request_template.md`, with the sections the `open-pr` skill already writes. The skill points at the template, so the two cannot drift.
- `.github/workflows/ai-review.yml`: an AI reviewer using `anthropics/claude-code-action`, with the `reviewer` agent's instructions.
- `scripts/pr-spec-path.mjs`: reads the PR body, finds the `Spec:` line, validates it, and prints the spec path. No dependencies, so it runs before `pnpm install`.
- `.github/CODEOWNERS`: `* @sbush92`.
- `docs/github/ruleset-main.json` and the exact `gh api` command the maintainer runs to apply it.
- `AGENTS.md` Pull requests section and the Limits row for the CI reviewer's `--max-turns`.
- An "In CI" note in `.claude/agents/reviewer.md`: when run by `ai-review.yml`, the reviewer posts its report as one PR comment, and `pnpm check` counts as covered by the `check` job.

**Out:** (each item says where it goes instead)

- Applying the ruleset → the maintainer, by hand (product-owner decision). Agents only provide the file and the command.
- Required signed commits → later, after signing is tested on one PR (product-owner decision).
- Separate `integration` and `e2e` CI jobs → not needed: those tiers do not exist yet. `pnpm test:e2e` already runs in the `check` job.
- Turning off the agent sandbox in CI → guardrails (Layer 10), which adds the sandbox.
- Migration review label → not needed: no database.

## Behaviour

**PR template** has these sections, in order: What changed and why; Spec (with a `Spec: docs/specs/<slug>.md` line); Acceptance criteria (a table: AC, Proved by, Status); Commands run; Migrations; Risks; Reviewer checklist. It ends with a footer: a human merges, agents never merge, approve or enable auto-merge. The checklist, which the agent ticks (amended 2026-12-26, see Decisions):

- the spec is approved and linked;
- every criterion has an `AC-n:` test or a recorded live procedure;
- no test was weakened, skipped or edited to pass;
- docs the change affects are updated;
- no secrets in the diff;
- every check has **finished** and is green before merging.

**`pr-spec-path.mjs`** reads the PR body from the `PR_BODY` environment variable (never interpolated into a shell command: the body is untrusted text).

- It looks for lines that are exactly `Spec: <path>`.
- It succeeds only when there is exactly one such line, the path matches `^docs/specs/[a-z0-9]+(-[a-z0-9]+)*\.md$`, and the file exists. It prints the path and exits 0.
- Otherwise it exits 1 with one line starting `pr-spec-path:` that says what was wrong (no line, more than one line, bad pattern, file missing).

**AI reviewer workflow (`ai-review.yml`):**

- Opt-in (amended 2026-12-11): runs only on the `pull_request` event `labeled`, and the job runs only when the label is `ai-review`. Adding the label reviews the PR once; to review again, remove the label and add it back. A `concurrency` group per PR cancels an older run.
- Skips drafts, and skips PRs from forks (the head repository is not this repository): a fork's PR gets no secret and must not run with one.
- Permissions: `contents: read`, `pull-requests: write`. Job timeout: 15 minutes.
- Steps: check out with `actions/checkout@v7` (full history), run `pr-spec-path.mjs`, then run `claude-code-action` with:
  - `claude_code_oauth_token` from the `CLAUDE_CODE_OAUTH_TOKEN` repository secret (amended 2026-12-11), so the run uses the maintainer's Claude subscription. The maintainer makes the token with `claude setup-token`. No `anthropic_api_key`;
  - `github_token: ${{ secrets.GITHUB_TOKEN }}`, so the job needs no `id-token: write` and no GitHub App token exchange;
  - `use_sticky_comment: true`, so a later label run updates the same comment;
  - a prompt that tells it to follow `.claude/agents/reviewer.md`, gives it only the spec path and the base ref, and tells it to post its report as **one** PR comment;
  - `--max-turns 30` and `--permission-mode default`, so the allowlist below is strict (the action's default mode is not);
  - a tool allowlist of exactly: `Read`, `Grep`, `Glob`, `Bash(git diff:*)`, `Bash(git log:*)`, `Bash(git show:*)`, `Bash(gh pr diff:*)`, `Bash(gh pr comment:*)`.
- If the spec line is missing or invalid, the job fails with the `pr-spec-path:` message, and the reviewer does not run.
- The action loads `.claude/` and `AGENTS.md` from the **base branch**: a change to the reviewer reaches CI only after it merges. Its comments may describe base-branch files as changes; check against the committed diff.
- Hooks: the project's hooks load in the action as in any session. The reviewer only reads, but the action restores `.claude/` and `AGENTS.md` from the base branch, so on a PR that changes them the tree is dirty and `stop-check` may run `pnpm check` (no `node_modules` in this job) and block the stop once. On PR #9 the job still ended 16 s after the review comment. Skipping `stop-check` in CI, if wanted, is its own PR.

**Ruleset (`docs/github/ruleset-main.json`)** for the default branch: block deletion and force-push (`non_fast_forward`), require a pull request (0 approvals: one maintainer), and require the `check` and `pr-title` status checks to pass on an up-to-date branch. No bypass actors. The maintainer applies it with:

```sh
gh api -X POST repos/sbush92/ai-bootstrap/rulesets --input docs/github/ruleset-main.json
```

**Template note:** `CODEOWNERS` and the ruleset command name this repository's maintainer. A project that copies the template changes them; the Pull requests section says so.

## Acceptance criteria

All test files are in `packages/harness/test/`.

- **AC-1:** Given `.github/pull_request_template.md`, then its `##` headings are, in order, What changed and why, Spec, Acceptance criteria, Commands run, Migrations, Risks, Reviewer checklist; the Spec section has a line `Spec: docs/specs/<slug>.md`; the checklist has the six items above, including that every check has finished green; and the file ends with the human-merges footer. — `pr-loop.test.ts`
- **AC-2:** Given the `open-pr` skill, then the `##` headings of the PR body it writes match the template's headings exactly, and its Steps tell the agent to fill in the template. — `pr-loop.test.ts`
- **AC-3:** Given each case in `packages/harness/test/fixtures/pr-loop/spec-lines.json`, when `pr-spec-path.mjs` runs with that body in `PR_BODY` (from a temp copy of the repo, `cleanEnv()`), then it exits and prints as the case says. The cases cover:
  - a valid line for an existing spec → exit 0, prints the path;
  - the same body with `\r\n` line endings → exit 0;
  - no `Spec:` line; two `Spec:` lines;
  - `docs/specs/../../etc/passwd.md`, `/abs/docs/specs/x.md`, `docs/specs/x.md; rm -rf /`, `docs/specs/_template.md`, `docs/specs/X.md`;
  - a well-formed path to a spec that does not exist;

  each failure → exit 1 with a `pr-spec-path:` line. — `pr-spec-path.test.ts`

- **AC-4:** Given `.github/workflows/ai-review.yml`, when parsed, then:
  - it triggers only on `pull_request` with types exactly `labeled` (amended 2026-12-11);
  - the job's `if` requires the label name `ai-review`, and skips drafts and forks;
  - permissions are exactly `contents: read` and `pull-requests: write`;
  - `timeout-minutes` is 15;
  - checkout is `actions/checkout` v7 or later;
  - it runs `scripts/pr-spec-path.mjs` with `PR_BODY` from the event in `env`, and no `run:` step contains `${{` with `github.event.pull_request.body` or `.title`;
  - it has a `concurrency` group keyed on the PR with `cancel-in-progress: true`;
  - it uses `anthropics/claude-code-action` pinned to a version, with `claude_code_oauth_token` from `secrets.CLAUDE_CODE_OAUTH_TOKEN` and no `anthropic_api_key` input, `github_token` from `secrets.GITHUB_TOKEN`, and `use_sticky_comment` true;
  - its `claude_args` has `--max-turns` equal to the CI reviewer value in the `AGENTS.md` Limits table, `--permission-mode default`, and an allowed-tools list equal to the eight tools above;
  - its prompt names `.claude/agents/reviewer.md` and asks for one comment.

  — `pr-loop.test.ts`

- **AC-5:** Given `.github/CODEOWNERS`, then it has exactly one rule, `* @sbush92`. — `pr-loop.test.ts`
- **AC-6:** Given `docs/github/ruleset-main.json`, then it targets the default branch, is `active`, has no bypass actors, and has rules `deletion`, `non_fast_forward`, `pull_request` (0 required approvals) and `required_status_checks` with exactly `check` and `pr-title` and strict (up-to-date) on. — `pr-loop.test.ts`
- **AC-7:** Given `AGENTS.md`, then the Pull requests section names the template, the AI reviewer, CODEOWNERS and the ruleset command; says the default review runs in session and the CI reviewer is opt-in with the `ai-review` label and the `CLAUDE_CODE_OAUTH_TOKEN` secret (amended 2026-12-11); says to merge only after every check has finished; says the reviewer loads `.claude/` from the base branch; and the Limits table's CI reviewer row has a number and `.github/workflows/ai-review.yml`. — `pr-loop.test.ts`
- **AC-8 (live procedure):** After merge, with the reviewer's repository secret set. Cases 1 to 3 ran on `ANTHROPIC_API_KEY` and the old triggers, before the 2026-12-11 amendment; case 4 checks the amended workflow:
  1. Open a PR with a valid `Spec:` line → the `ai-review` job succeeds and posts exactly one comment in the reviewer's report format.
  2. Mark a PR as draft and push → the job is skipped.
  3. Open a PR whose body has no `Spec:` line → the job fails with a `pr-spec-path:` message, and no comment is posted.
  4. (2026-12-11) With the `CLAUDE_CODE_OAUTH_TOKEN` secret set: a push to a PR without the `ai-review` label runs no review job; adding the label runs it once and posts one comment.

  Results recorded in this spec.

- **AC-9 (live procedure):** After merge, the maintainer applies the ruleset with the command above. Then:
  1. `gh api repos/sbush92/ai-bootstrap/rulesets` lists it as active.
  2. `git push origin HEAD:main` from a branch is rejected.
  3. A PR whose `check` is red or still running cannot be merged.

  Results recorded in this spec.

- **AC-10:** Given `.claude/agents/reviewer.md`, then it has an "In CI" section that names `.github/workflows/ai-review.yml`, allows exactly one PR comment with `gh pr comment` there, and says `pnpm check` is covered by the `check` job; and the subagents tests still pass (its frontmatter, tools and Never list are unchanged outside that section). — `pr-loop.test.ts`
- **AC-11 (2026-12-11):** Given the `open-pr` skill, then before the commit its Steps run the `reviewer` subagent in session with only the spec path and the base ref (or reuse the last round from `implement-spec` when the diff has not changed since), stop on blocking findings, and put the verdict in the PR body under Commands run; and the PR template's Commands run section has a line for the in-session review. — `pr-loop.test.ts`
- **AC-12 (2026-12-26):** Given the PR template and the `open-pr` skill, when the test reads them, then the template's Reviewer checklist has a comment that says the agent ticks what it has checked and leaves the rest empty with a reason; `open-pr` step 8 says the same and leaves the last item empty; its fix step says to go through the list again and untick the last item; its queue step ticks the last item only after `pnpm pr:queue` reports the PR queued; and its Never list forbids ticking an item the agent has not checked. — `pr-loop.test.ts`

## Open questions

Each has a default answer that applies if nobody answers.

- Is the AI review a **required** check in the ruleset? → default: no. The AI review is advisory, so a missing secret or an API outage never blocks a merge; the human reads its comment before merging.
- What does the AI reviewer do on a PR without a valid `Spec:` line? → default: the job fails, with the `pr-spec-path:` message. Every PR needs a spec (Definition of done), so a red review job is the right signal.
- Pin `claude-code-action` to a major tag (`@v1`) or a commit SHA? → default: the major tag, like the other actions in this repo. Guardrails (Layer 10) can move all actions to SHAs together.
- Do the project's hooks run inside the AI reviewer? → default: yes, unchanged. The guards are useful there, and `stop-check` finds a clean tree. If CI shows a problem, it is fixed in its own PR.
- Model for the AI reviewer? → default: the action's default model; no `--model` flag, so the template does not pin an ID that ages.

## Decisions

Product-owner decisions, dated.

- 2026-12-27: `pr-title` joins `check` as a required status check (AC-6), ported from template PR 110. The product owner approved this in `docs/specs/commit-conventions.md` (AC-6, 2026-12-17). The entries below that say only `check` is required are from before it; the AI review stays advisory.
- 2026-12-26: The product owner approved AC-12, ported from template PR 101: agents tick the PR checklist.
  - The agent that opens the PR ticks each item it has checked itself. An item that isn't true, that it couldn't check, or that only a human can confirm stays empty, with a short reason on the same line.
  - "Every check has finished and is green" is ticked only after `pnpm pr:queue` reports the PR queued. An earlier edit starts the `review-verdicts` check again, which makes `pr:queue` refuse the PR. A human who queues or merges the PR ticks it themselves.
  - After a pushed fix, the agent goes through the list again and unticks the last item.
  - No script checks the boxes. They replace no verdict or check.
- 2026-12-11: The product owner found the CI reviewer too costly on an API key, and asked to use the Claude subscription, keep the workflow as a portfolio example, keep it non-blocking and do reviews in session. So:
  - the default review is the `reviewer` subagent, run in session by `open-pr` (and by `implement-spec`), with its verdict in the PR body (AC-11);
  - `ai-review.yml` stays as an example, opt-in per PR with the `ai-review` label (AC-4);
  - it authenticates with `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token`, not `ANTHROPIC_API_KEY`;
  - it stays advisory: only `check` is required.

- 2026-12-10: Spec approved by the product owner with all five defaults:
  - only `check` is a required status check; the AI review is advisory;
  - a PR without a valid `Spec:` line fails the AI review job;
  - `claude-code-action` is pinned to its major tag;
  - the project's hooks load in the reviewer unchanged;
  - no `--model` flag: the action's default model.
- 2026-12-10: Plan approved, and the spec amended after checking the claude-code-action docs:
  - `github_token: ${{ secrets.GITHUB_TOKEN }}`, permissions stay `contents: read` and `pull-requests: write`;
  - `--permission-mode default` makes the tool allowlist strict;
  - `use_sticky_comment: true` and a per-PR `concurrency` group keep it to one comment;
  - `reviewer.md` gets an "In CI" note (AC-10);
  - PR bodies with `\r\n` line endings are accepted (AC-3 case).
- 2026-12-23 (`model-selection`): "no `--model` flag" is replaced. The workflow sets `--model` and `--effort` from `docs/models.md`; an alias pins no ID that ages.
- 2026-12-26 (`approval-rules`): since PR 15 the `ai-review` check is red when the reviewer's verdict is `blocked`, `partial` or missing, so `pnpm pr:queue` refuses that PR. It is still opt-in and not a required check. An agent also queues its own PR once every check is green. See `docs/specs/approval-rules.md`.

## Dependencies

- subagents (implemented): the `reviewer` agent's instructions and report format.
- skills (implemented): `open-pr` writes the PR body.
- hooks (approved; AC-13 pending): the hooks the reviewer action loads.
- Product-owner decisions in `docs/harness-plan.md`: `CLAUDE_CODE_OAUTH_TOKEN` secret (was `ANTHROPIC_API_KEY` until 2026-12-11), CODEOWNERS requested not required, signing not required yet, ruleset applied by hand.

## Live procedure results

Filled in after merge for AC-8 and AC-9: date, command, result, link.

**AC-8, case 1 (2026-12-10):** passed. PR #9 and PR #10 each ran the `ai-review` job to success and got exactly one comment from `github-actions[bot]` in the reviewer's report format ([PR #9 comment](https://github.com/sbush92/ai-bootstrap/pull/9#issuecomment-7574294899), [PR #10 comment](https://github.com/sbush92/ai-bootstrap/pull/10#issuecomment-7574422713)).

**AC-8, case 2 (2026-12-10):** passed. PR #11 opened as a draft. A push while it was a draft ran `ai-review` as skipped ([run](https://github.com/sbush92/ai-bootstrap/actions/runs/48469835810)).

**AC-8, case 3 (2026-12-10):** passed. PR #11 went ready for review with no `Spec:` line. `ai-review` failed with ``pr-spec-path: no `Spec: docs/specs/<slug>.md` line in the PR body``, and no comment was posted ([run](https://github.com/sbush92/ai-bootstrap/actions/runs/48469941893)).

**AC-9 (2026-12-13):** passed ([ruleset](https://github.com/sbush92/ai-bootstrap/rules/29421429)).

1. Ruleset 29421429 is applied to `~DEFAULT_BRANCH`. `gh api repos/sbush92/ai-bootstrap/rulesets/29421429` shows it `active` with no bypass actors and four rules: `deletion`, `non_fast_forward`, `pull_request` and `required_status_checks` (`check`, strict). That matches `docs/github/ruleset-main.json`. It was first made by hand in the web UI and then set from the file's rules with `gh api -X PUT`, because the UI offered no check to pick.
2. The maintainer ran `git push origin HEAD:main` with an empty commit from a throwaway branch. It was rejected: `GH013: Repository rule violations found for refs/heads/main`, with "Changes must be made through a pull request" and "Required status check "check" is expected".
3. The maintainer reported, without a link, that they had seen GitHub block the merge of a PR whose `check` was not yet green. The record does not say whether the check was red or still running.
