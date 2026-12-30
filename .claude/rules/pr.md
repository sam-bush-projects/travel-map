---
paths:
  - ".github/**"
  - "docs/github/**"
  - "docs/setup.md"
  - ".claude/skills/open-pr/SKILL.md"
  - "scripts/{pr-conflicts,pr-queue,pr-spec-path,conflict-autofix,review-verdicts,pr-verdicts,security-paths,commit-subject}.mjs"
  - "packages/harness/test/{pr-*,review-verdicts}.test.ts"
---

# Pull requests

Detail behind the Pull requests section of `AGENTS.md`, which keeps what every PR needs. Spec: `docs/specs/pr-loop.md`.

Review:

- **Review in session (default):** `open-pr` runs the `reviewer` subagent in session before the commit, with only the spec path and the base ref, and puts its verdict in the PR body under Commands run. It costs no CI run.
- **Security review:** before every push, `open-pr` runs `pnpm review:verdicts`, and /security-review if a path in `.github/security-paths.txt` changed. Its verdict goes under Commands run. Spec: `docs/specs/review-verdicts.md`.
- **Verdict check:** `.github/workflows/review-verdicts.yml` runs `scripts/review-verdicts.mjs --check` and is red when a verdict line is missing or not passing. Fix the description (`open-pr` step 11). Not required, but `pnpm pr:queue` refuses it while red; a newer `success` run on the same commit clears it. It also refuses a PR, except Dependabot's, whose `review-verdicts` runs on the head commit include no `success` (only skipped): edit the description to start a new run.
- **AI reviewer (opt-in example):** `.github/workflows/ai-review.yml` runs the `reviewer` agent only when a non-draft PR from this repository gets the `ai-review` label, and keeps one comment per PR. To review again, remove the label and add it back. The job is red when the reviewer's verdict is `blocked`, `partial` or missing, so `pnpm pr:queue` refuses the PR. It is not a required check: the human can still merge. A missing or invalid `Spec:` line fails it with a `pr-spec-path:` message.
- The AI reviewer loads `.claude/` and `AGENTS.md` from the **base branch**: a change to the reviewer reaches CI only after it merges. Check its comments against the committed diff.
- It needs the `CLAUDE_CODE_OAUTH_TOKEN` secret (`claude setup-token`, the maintainer's subscription) and the `ai-review` label: human steps in `docs/setup.md`.
- It runs the reviewer with the sandbox off: hosted runners can't start it. The `--settings` JSON in `claude_args` denies `pnpm`, `npm`, `npx` and `node`, so PR code does not run. The reviewer keeps its `--allowedTools`; credential hiding is off in CI (see Known gaps in `.claude/rules/guardrails.md`).

Writing, fixing and merging:

- **Template:** the `open-pr` skill writes the same headings as `.github/pull_request_template.md`.
- **Title check:** `.github/workflows/pr-title.yml` runs `scripts/commit-subject.mjs --title` and is red when the title is not `<type>(<scope>): <summary>` (scope optional, 100 characters at most). Required. Editing the title runs it again. Spec: `docs/specs/commit-conventions.md`.
- A draft PR can't be merged half-fixed, so an agent marks the PR draft while it fixes it (`open-pr` step 11).
- Should-fix findings go under **Risks** where the human can read them (`open-pr` step 2). Unlisted, they were merged and needed a follow-up PR (job-alerts #41).
- **A workflow that runs `main`'s copy of a script** (`pr-conflicts.yml`, for example) can't use an option that the same PR adds to that script: the run fails until the PR merges. Merge the script first, then the workflow that uses it. If one PR must have both, the workflow checks that `main`'s script has the option and skips with a notice if not, because `pnpm pr:queue` refuses a red run (ai-bootstrap #54 failed four times this way).
- **A workflow that needs human setup** (a secret, a cluster, an environment) is skipped until that setup is done: `if: vars.<NAME> == 'true'` on the job, with the variable as the last step of its row in `docs/setup.md`. Without it, 15 job-alerts deploys failed in one week. The conflict autofix does the same by checking for its secret.

Conflicts:

- **Cross-PR conflicts:** `.github/workflows/pr-conflicts.yml` runs `scripts/pr-conflicts.mjs --all --json` on PR events and keeps one `<!-- pr-conflicts -->` comment on each open PR that conflicts with another open PR. Advisory, never a required check, skipped for fork PRs.
- **Conflict autofix:** after each merge, `conflict-autofix.yml` has Claude push a merge commit to same-repo PRs that conflict with `main`, never to forks. If it can't: label `conflict-autofix-failed`. Opt out: label `no-conflict-autofix`.

Repository settings:

- **CODEOWNERS:** `.github/CODEOWNERS` requests the maintainer's review. Requested, not required.
- **Ruleset:** `docs/github/ruleset-main.json` blocks deletion and force-push on `main`, requires a PR and requires `check` and `pr-title` to pass on an up-to-date branch. The maintainer applies it once, by hand, with the command in `docs/setup.md`; agents never do.
- Every repository setting (ruleset, secret scanning, secrets, labels, workflow state, template flag) is a human step. Give the exact command and keep its row in `docs/setup.md` current. Apply the ruleset from the file, not the GitHub UI; to replace a UI-made one, `PUT` the file to `rulesets/<id>` (not while the queue is on: `docs/setup.md`, Merge queue notes).
- A PR that adds or removes a language lists the CodeQL default-setup change under Risks, if code scanning is on: it is a repository setting, so a human makes it.
- This repo was copied from `sam-bush-projects/ai-bootstrap` on 2026-12-25; its setup steps are in `docs/setup.md`.

Merge queue:

- On in this repo since 2026-12-25, as a rule inside the `main` ruleset (`docs/setup.md`, Merge queue notes). An agent queues a PR only with `pnpm pr:queue <n>` (`scripts/pr-queue.mjs`), its own PR once every check is green, any other only when the human asked for that PR (`open-pr` step 13, which also lists what stops it).
- If it is ever off, the maintainer can turn it on with `docs/github/ruleset-merge-queue.json` and must keep auto-merge allowed, which `pnpm pr:queue` needs (see `docs/setup.md`); only org-owned repos can use it. Never apply that file while the queue is on.
- The queue re-runs required checks on a `merge_group` event. Every workflow behind a required check must also trigger on `merge_group`, or queued PRs wait forever. `ci.yml` and `pr-title.yml` have the trigger; for any other required workflow, merge the trigger in its own PR before the check is required.
- Queue a stacked PR only after its base has merged and GitHub has retargeted it to `main`.
- Keep a stacked PR draft until then too: `review-verdicts` compares with `main`, so it is red for the parent's files, and it skips drafts.
