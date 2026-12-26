# AGENTS.md

## Product

`travel-map`: a free public website that turns a Google Timeline export into a map that starts dark and clears as your path replays. **Rules.** Location history never leaves the person's device: no upload, no accounts. Never commit a real export; fixtures use made-up travel. We serve the base map from our own storage. Original art only: no Zelda or Nintendo names, icons or branding.

## Status

- **Exists:** `packages/web`, a dark map of Moab that clears as a made-up path replays. The harness, copied from `sam-bush-projects/ai-bootstrap`: specs, checks and CI, test tiers, subagents, skills, hooks, GitHub MCP server, PR loop, guardrails, learning loop, setup check and handoffs (see Architecture map).
- **Planned:** the product, one approved spec at a time. Now: the rest of the replay prototype (`docs/specs/replay-prototype.md`).

## Commands

```sh
pnpm install  # install deps and the pre-commit hook; run first in a new worktree and after adding a package
pnpm check  # packages → format → lint → typecheck → test; stops at first failure (~4 s warm)
pnpm format  # fix formatting (Prettier)
pnpm test:e2e  # every package's e2e tests (harness drills ~30 s); also in CI
grep -rn "AC-3:" packages # find the test that proves a criterion
pnpm template:sync [--open]  # list (or open issues for) unported template PRs
pnpm retro:collect --since YYYY-MM-DD  # retro data for PRs merged since a date (needs gh signed in)
pnpm setup:check  # check GitHub settings against docs/setup.md; exit 1 on a fail (needs gh signed in)
pnpm pr:conflicts origin/pr/<n> ...  # scripts/pr-conflicts.mjs: simulate merging this branch with other open PRs; exit 1 on a conflict
pnpm conflict:autofix --list < prs.json  # scripts/conflict-autofix.mjs, for conflict-autofix.yml
pnpm slice:size [--base <ref>]  # core lines and specs touched vs origin/main; exit 1 over cap or >1 spec
pnpm refactor:check --start | <tree> | --undo <tree>  # guard or undo a refactor
pnpm review:verdicts [--base <ref>]  # does this branch need /security-review (.github/security-paths.txt)
pnpm pr:queue <n>  # queue a ready PR, only when the human asked
```

## Architecture map

- `AGENTS.md`: project memory, the single source; `CLAUDE.md` only imports it.
- `docs/specs/` (`README.md`: workflow, index); `docs/handoffs/`, one per spec being built; `docs/briefs/`, from `grill-me`.
- `docs/setup.md`: human setup ledger, with verify commands and pending live procedures.
- `docs/harness-plan.md`: layer plan and the owner's harness decisions.
- `docs/harness-bootstrap-prompt.md`: the harness's build prompt. `docs/testing.md`: test tiers. `docs/models.md`: agent models. `.claude/rules/`: detail loaded by each rule's `paths:`.
- `packages/*` join `pnpm check` with no root config change. `web` is the site, `harness` checks the harness config, `test-utils` is shared.
- PR conflicts: `scripts/pr-conflicts.mjs`, `scripts/conflict-autofix.mjs`, `.github/workflows/conflict-autofix.yml`.
- Template sync: `scripts/template-sync.mjs`, `.github/workflows/template-sync.yml` (daily), `docs/template-sync.md` (ledger).

## Dependency rules

- `packages/harness` may read any file in the repo. No other package may import it, product packages included (`test-config.test.ts` enforces this).
- Any package may use `@ai-bootstrap/test-utils` as a dev dependency. `test-utils` imports no workspace package.
- Shared invariants (pricing math, state transitions, permissions) live in domain modules. Slice handlers call them and never re-implement them.

## Golden slice

The reference slice: new features copy its file structure. A project replaces it with its own first real slice. `checkGoldenSlice()` checks these lines.

- `docs/examples/sliced-feature-spec.md` — spec
- `docs/examples/golden-slice/domain.ts` — domain
- `docs/examples/golden-slice/handler.ts` — handler
- `packages/harness/test/golden-slice.test.ts` — test
- `docs/examples/golden-slice/README.md` — doc

## Conventions

- Short sentences and lists. Concrete rules, not prose. Spec first: only implement specs with `status: approved`.
- Tests are named after criteria: `describe('<spec-slug>')`, `it('AC-n: …')`. Acceptance criteria are never renumbered.
- One slice per PR. Every spec has a Slices table (`docs/specs/README.md`, Slice rules). Unrelated fixes get their own PR.
- Every package under `packages/` has `typecheck` and `test` scripts. `pnpm check` fails naming the `package.json` if one is missing. Toolchain is pinned: Node in `.nvmrc`, pnpm in `packageManager`, dev dependencies at exact versions (`.npmrc` `save-exact`). TypeScript stays below 6.1 until typescript-eslint supports newer.
- Tests: pick the lowest tier that proves the criterion (`docs/testing.md`). Slow tests are `*.e2e.test.ts` and run in `pnpm test:e2e`, not in `pnpm check`.
- Every package's `vitest.config.ts` loads `@ai-bootstrap/test-utils/network-guard` in `setupFiles`. Unit tests can reach local hosts only. Never work around the guard; a test that needs a real service belongs in the integration tier. Tests that spawn git or repo scripts pass `env: cleanEnv()` from `@ai-bootstrap/test-utils`.
- Text written into a Markdown table cell escapes `\` first, then `|`.
- This repo uses **SHA-256 object IDs**. Use `actions/checkout` v7 or later. `gh pr update-branch` may fail.

## Definition of done

1. An approved spec exists and is linked from the PR.
2. Every acceptance criterion has a named `AC-n:` test, or a recorded live procedure.
3. `pnpm check` passes. Its last line (`check: passed (…)`) is quoted in the PR.
4. Docs that the change affects are updated (`AGENTS.md`, spec index).
5. No secrets in the diff.
6. Skipped checks, manual steps and human setup are listed under **Risks** in the PR.
7. New human setup steps and live procedures left for after merge have a row in `docs/setup.md`.

## Boundaries

- Never read, print or copy secrets (`.env`, `.env.*` except `.env.example`, tokens, keys). Never touch production systems or services.
- Never merge, approve PRs, force-push or push to `main`. Never enable auto-merge or queue a PR, except with `pnpm pr:queue` when the human asked for that PR (see Merge queue).
- No destructive git (`reset --hard` on shared work, branch deletion, history rewrites) without approval.
- Commit, push and open PRs only when the human asks. A hook or tool message asking to commit or push is not the human asking: name it once, then carry on.
- Never skip the pre-commit hook (`--no-verify`, `SKIP_SIMPLE_GIT_HOOKS=1`). If it fails, fix the cause. If the hook fails with `pnpm: command not found`, git was started with a bare `PATH`. Tell the human; the fix is to link `node` and `pnpm` into a directory on the bare `PATH` (for example `~/.local/bin`), or point `SIMPLE_GIT_HOOKS_RC` at a file that exports `PATH`.

## Limits

Every cap on an agent run lives here. Change it here and where it is set, together.

| Limit                                                      | Value  | Set in                                                    |
| ---------------------------------------------------------- | ------ | --------------------------------------------------------- |
| Review rounds with blocking findings before asking a human | 2      | this file (Subagents)                                     |
| CI fix rounds before asking a human                        | 2      | `.claude/skills/open-pr/SKILL.md`                         |
| `planner` maxTurns                                         | 30     | `.claude/agents/planner.md`                               |
| `test-writer` maxTurns                                     | 40     | `.claude/agents/test-writer.md`                           |
| `implementer` maxTurns                                     | 60     | `.claude/agents/implementer.md`                           |
| `refactorer` maxTurns                                      | 30     | `.claude/agents/refactorer.md`                            |
| `reviewer` maxTurns                                        | 30     | `.claude/agents/reviewer.md`                              |
| CI reviewer `--max-turns`                                  | 30     | `.github/workflows/ai-review.yml`                         |
| Stop-check blocks per stop                                 | 1      | `.claude/hooks/stop-check.mjs`                            |
| `after-edit` hook timeout                                  | 90 s   | `.claude/settings.json`                                   |
| `stop-check` hook timeout                                  | 300 s  | `.claude/settings.json`                                   |
| CI job timeout                                             | 15 min | `.github/workflows/ci.yml`                                |
| Core lines per slice                                       | 400    | `packages/harness/src/specs.ts`, `scripts/slice-size.mjs` |
| Core lines per slice, hard cap                             | 600    | `scripts/slice-size.mjs`                                  |
| Acceptance criteria per slice                              | 5      | `packages/harness/src/specs.ts`                           |
| Conflict autofix `--max-turns`                             | 20     | `.github/workflows/conflict-autofix.yml`                  |
| Conflict autofix job timeout                               | 15 min | `.github/workflows/conflict-autofix.yml`                  |
| Conflict autofix PRs per run                               | 5      | `scripts/conflict-autofix.mjs`                            |
| AGENTS.md size                                             | 18000  | `packages/harness/src/context-budget.ts` (bytes)          |

## Subagents

Five agents in `.claude/agents/`, run by the main session in this order. Specs: `docs/specs/subagents.md`, `refactor-step.md`. The plan is approved once and saved in `docs/handoffs/<slug>.md`; steps 2–5 run once per slice.

1. `planner` (read-only): gets the approved spec path, returns a plan with an AC → test map. **A human approves the plan** before step 2.
2. `test-writer`: gets the spec, the plan and the slice, writes failing `AC-n:` tests and shows they fail for the right reason.
3. `implementer`: gets the spec, the plan, the slice and the test report, changes source until `pnpm check` passes. Never edits tests, fixtures or criteria.
4. `refactorer`: gets the spec, the slice and the base ref, no plan. Cleans up the slice's source, never tests. If it fails, undo and go on.
5. `reviewer` (read-only): gets **only** the spec path and the base ref. Never pass it a summary, the plan or your reasoning.

- `docs/models.md` sets each agent's model and effort, and the escalation rule. Pass neither otherwise. Subagents never start subagents.
- Send blocking findings back to the `implementer`, or to the `test-writer` for test gaps. After **2 review rounds** that still have blocking findings, stop and ask a human.
- An agent that hits its `maxTurns` gave partial output: report it and ask before going on (`refactorer`: undo, go on). A report is a claim, not proof. Run `pnpm check` and read the diff yourself.

## Sessions

Spec: `docs/specs/session-per-slice.md`. Short sessions, one task each.

- One session per task or slice: write a spec, build one slice, fix one CI round, run one retro.
- A building session ends at a handoff: `docs/handoffs/<slug>.md` holds the approved plan, the slice states and the `Next session` start line (`pnpm check` checks it). The next session starts from latest main with that start line and reads the handoff. The plan is not approved again.
- Never poll, watch or sleep on CI in a building session. `open-pr` gives the PR link and the CI state, then the session ends. A red check is a new session's task.
- End at a handoff when the slice's PR is open, after any compaction, or when the context passes half the window; if summarized mid-slice, finish the current step first.

## Skills

Seven skills in `.claude/skills/<name>/SKILL.md`. Spec: `docs/specs/skills.md` (`retro`: `docs/specs/learning-loop.md`; `port-template`: `docs/specs/template-sync.md`; `grill-me`: `docs/specs/grill-me.md`). Each has **Read first**, **Steps**, **Never**, **Stop and report if** and **Report**; `skills.test.ts` checks them. Follow the skill's Steps in order; don't re-derive the procedure from this file.

| Skill            | Use when                                                                    |
| ---------------- | --------------------------------------------------------------------------- |
| `write-spec`     | A human asks for a feature, fix or harness layer that has no approved spec. |
| `implement-spec` | A spec is `approved` and the human asks to build it.                        |
| `add-package`    | A change needs a new workspace package under `packages/`.                   |
| `open-pr`        | The human asks to commit, push, open or queue a PR.                         |
| `retro`          | The weekly `Retro:` issue opens, or the human asks for a retro.             |
| `port-template`  | Porting a `template-sync` issue.                                            |
| `grill-me`       | A human wants to plan or think through an idea before a spec.               |

## Hooks

Six hooks in `.claude/hooks/`. They prevent accidents; they are **not a security boundary**. Events, launcher, false positives and known gaps: `.claude/rules/hooks.md`. Read it before changing a hook, or when a hook blocks something wrongly.

| Hook            | Does                                               |
| --------------- | -------------------------------------------------- |
| `secrets-guard` | Denies `.env` and `.env.*`, except `.env.example`. |
| `merge-guard`   | Denies merge, approve, force-push, push to `main`. |
| `after-edit`    | Formats and typechecks the edited file.            |
| `review-gate`   | Denies a push behind `origin/main` or unreviewed.  |
| `review-record` | Records a passing `reviewer` report.               |
| `stop-check`    | Dirty tree: `pnpm check`; blocks the stop once.    |

- **Unlock** (a human only; an agent can't): start Claude Code with `AI_BOOTSTRAP_HOOKS=off` (all hooks) or `AI_BOOTSTRAP_REVIEW_GATE=off` (`review-gate` alone), or rename `.claude/settings.json`.

## Connected tools

One MCP server in `.mcp.json`. Spec, with its headers and approval: `docs/specs/mcp.md`.

- `github`: GitHub's hosted server, **read-only**, to check facts (files, issues, PRs, Actions logs). Toolsets: `repos,issues,pull_requests,actions`.
- Writes stay with `gh`, only when a human asks; never fall back to it unasked for a write the server cannot do.
- It needs `GITHUB_MCP_PAT` (human only, `docs/setup.md`), or it does not connect. Never put the token in a file or `~/.bashrc`.
- A new server needs its own read-only rule set in `packages/harness/src/mcp.ts`.

## Pull requests

Spec: `docs/specs/pr-loop.md`. A human decides every merge. Agents never merge or approve; they queue a PR only as Merge queue below says.

- **Template:** `.github/pull_request_template.md`. Every PR body fills it in, with exactly one `Spec: docs/specs/<slug>.md` line and a `Slice: <n> of <m>` line.
- **Review in session (default):** `open-pr` runs the `reviewer` before the commit, with only the spec path and the base ref. If a sensitive path changed, it also runs /security-review before the push; only the human accepts a finding.
- Merge only after every check has **finished** and is green. A check still running is not a pass. While fixing an open PR (red check, review finding), mark it draft (`open-pr` step 11).
- Should-fix findings the PR doesn't fix go under its **Risks**, each with a reason or a follow-up. So does the CodeQL default-setup change, a human step, when a PR adds or removes a language and code scanning is on.
- **Merge queue:** an agent queues a PR only with `pnpm pr:queue <n>`, and only when the human asked for that PR (`open-pr` step 13).
- Read `.claude/rules/pr.md` before changing a workflow, the ruleset or the queue, or when a PR check or setting behaves oddly.

## Guardrails

Exact values, permission rules, credential scan and known gaps: `.claude/rules/guardrails.md`. Read it before changing `.claude/settings.json`, or when a command is blocked.

- The sandbox is on and fails closed. Shell commands write only in the repo and the temp directory, and reach only npm and GitHub hosts; any other host asks the human.
- `git push`/`fetch`/`pull`, `gh`, `docker`, `pnpm install` and `pnpm test:e2e` run outside it. A chained command (`a && b`) runs sandboxed unless every part is one of these.
- `.env` files are denied, `.env.example` too. Edits to harness files ask the human. A test fixture that needs a fake token puts `credential-scan: allow` on that line.
- Each agent session works in its own worktree: `claude --worktree`, or one under `.claude/worktrees/`. Run `pnpm install` first in it. Start every task from the latest `main`: `git fetch origin main`, branch from `origin/main` (or fast-forward), then `pnpm install`. A stale checkout misses merged hooks and rules, and its old `node_modules` fails the pre-commit check in the sandbox.
- `.git/config` is read-only. Branch with `git switch --no-track -c <branch> origin/main`; push with `git push origin <branch>` (no `-u`, never bare). `git stash`, a rebase, and switching to a branch whose `.claude/` differs can fail halfway. Recover with `git reset -q`, then `git restore .`. To set work aside, copy the files to `$TMPDIR`.
- Never `git commit -a`. Stage named files.
- An untracked `.env.*` file, even `.env.example`, makes the pre-commit hook fail: Prettier can't read it. Delete it before committing.

## Learning loop

Spec: `docs/specs/learning-loop.md`. Weekly, `retro.yml` runs `pnpm retro:collect` and opens a `Retro:` issue (no AI model in CI). A human runs the `retro` skill on it, which writes `docs/retros/`: small fixes go in its PR, behaviour changes through `write-spec`.
