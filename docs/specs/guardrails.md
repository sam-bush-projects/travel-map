---
status: approved
phase: harness
packages: [root, harness]
---

# guardrails: sandbox, permission rules, credential scan, worktree rules

Covers harness Layer 10.

## Problem

A bad agent run today is limited only by hooks, which are text checks and not a security boundary. A shell command can write anywhere the user can, reach any host, and read every credential variable in the environment. This layer limits the cost of a bad run. A sandbox fences the agent's shell, permission rules gate the files that steer the harness, and a scan keeps credentials out of the repository.

## Scope

**In:**

- A `sandbox` block in `.claude/settings.json`:
  - on, and fail closed;
  - writes only in the repo and the temp directory;
  - a network allowlist;
  - a short list of excluded commands;
  - credential variables hidden from sandboxed commands.
- A `permissions` block in `.claude/settings.json` with `allow`, `ask` and `deny` rules, and bypass-permissions mode turned off.
- A checker, `checkGuardrails()` in `packages/harness/src/guardrails.ts`, that the harness tests run against `.claude/settings.json`, plus bad fixtures in `packages/harness/test/fixtures/guardrails/`.
- A credential scan: `scanCredentials()` in `packages/harness/src/credentials.ts`, run by a harness test over every tracked file. It shares one list of token shapes with `checkMcpConfig()`.
- A test that every value in the `AGENTS.md` Limits table appears in the file the table names (the iteration caps).
- `AGENTS.md` Guardrails section: the sandbox, the rules, the sandbox's side effects and their workarounds, and the one-worktree-per-session rule.
- Exact steps for the maintainer to turn on GitHub secret scanning and push protection.
- `.github/workflows/ai-review.yml`: the reviewer runs with the sandbox off. Its `claude_args` pass `--settings` with JSON that turns the sandbox off and denies `pnpm`, `npm`, `npx` and `node` (AC-13); it sits above project settings. GitHub's runners can't give the sandbox the nested user namespace it needs, so every sandboxed command failed there (AC-11). The reviewer is confined by its `--allowedTools` list plus the project's `permissions.allow` rules; credential hiding is off in CI (see Decisions, 2026-12-11). There is no sandbox install step. pr-loop AC-4 must still pass.

**Out:** (each item says where it goes instead)

- Migration review → not needed: no database.
- Turning on secret scanning and push protection → the maintainer, by hand. Agents only give the command.
- Managed (organisation-wide) settings → out of scope for a template. A project that has them keeps them.
- Pinning GitHub Actions to commit SHAs → its own spec later, if wanted.
- Blocking the `test-writer` from editing source → later, as noted in the hooks spec.

## Behaviour

**Sandbox (`.claude/settings.json` → `sandbox`):**

- `enabled: true`, `failIfUnavailable: true`, `allowUnsandboxedCommands: false`. Claude Code exits at startup if the sandbox can't start (on Linux it needs `bubblewrap` and `socat`), and it can't re-run a failed command outside the sandbox.
- Filesystem: the default (writes in the working directory and the temp directory only). There is no `allowWrite` entry.
- `network.allowedDomains`: exactly `registry.npmjs.org`, `github.com`, `api.github.com`, `*.githubusercontent.com` (product-owner decision, 2026-12-09). Any other host prompts the human in the default mode.
- `excludedCommands`: exactly `git push *`, `git fetch *`, `git pull *`, `pnpm install*`, `docker *`, `pnpm test:e2e*`, `gh *`. These run outside the sandbox but still pass through the permission rules and the hooks.
  - `pnpm test:e2e*` is there because the brief lists e2e tests as excluded. The harness drills copy the repo to the temp directory and spawn git.
  - `gh *` is there so `gh` keeps its token while every other command loses it (see the open question).
- `credentials.envVars`, each `mode: "deny"`: `GITHUB_TOKEN`, `GH_TOKEN`, `GITHUB_MCP_PAT`, `ANTHROPIC_API_KEY`, `NPM_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`. Excluded commands are not sandboxed, so `gh` and `git push` still see the tokens they need.

**Permission rules (`.claude/settings.json` → `permissions`):**

- `disableBypassPermissionsMode: "disable"`.
- `allow`: routine read and check commands only. These are `pnpm check`, `pnpm format`, `pnpm test`, `pnpm lint`, `pnpm typecheck`, and `git status*`, `git diff*`, `git log*`, `git show*`, and exactly `git branch`, `git branch --show-current`, `git branch -a`, `git branch -r`. No `git branch*` wildcard: it would auto-allow `git branch -D`.
- `Edit(path)` rules cover every built-in file-editing tool, Write included; Claude Code never matches a `Write(path)` rule and warns about it at startup.
- `ask`: Edit on `.claude/**`, `.github/workflows/**`, `.mcp.json`, `AGENTS.md`, `CLAUDE.md`, `scripts/**`, `docs/github/**`, `packages/harness/**`. The last one is there because the harness tests enforce everything on this list.
- `ask` also holds `Bash(pnpm install*)` and `Bash(pnpm test:e2e*)`, because both run repo or dependency code outside the sandbox.
- `deny`:
  - Read and Edit on `.env` and `.env.*` in any directory;
  - `Bash(gh pr merge*)`, `Bash(gh pr review*--approve*)`, `Bash(git push --force*)`, `Bash(git push -f*)`, `Bash(git push * --force*)`, `Bash(git push * -f*)`, `Bash(git push * +*)`, `Bash(git push * main)`, `Bash(git push *:main)`, `Bash(git push * master)`, `Bash(git push *:master)`. These match a push that names `main` or `master` as the target, and not a branch such as `claude/domain-fix`.
- The planner checks these against the current Claude Code docs before tests are written:
  - the permission path syntax;
  - the sandbox keys `failIfUnavailable`, `allowUnsandboxedCommands`, `network.allowedDomains`, `excludedCommands`, and `credentials.envVars` with `mode: "deny"`;
  - how `excludedCommands` matches a compound command such as `git push x && curl …`.
- The rules sit beside the hooks: the hooks stay as they are and catch what text rules miss.
- Known gaps: `gh pr review -a` (the short approve flag), and pushes to `main` written in other forms (`refs/heads/main`, or options after the refspec). `merge-guard` still catches the push forms it knows. These go in the `AGENTS.md` known gaps list.
- Known gap: excluded commands run repo code without the sandbox. `pnpm install` runs dependency lifecycle scripts, and `pnpm test:e2e` runs any `*.e2e.test.ts`, both with the tokens visible and no network fence. See the open question on mitigations.

**`checkGuardrails(settingsText)`** returns a list of problems, each naming the rule broken. An empty list means pass. It checks every value above: each list is compared as a set, so an extra or missing entry fails. Malformed JSON is one problem, not an exception.

**`scanCredentials(files)`** returns `path:line: <shape>` for each match. Shapes: the GitHub token prefixes (`ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_`) with a real-length body, `sk-ant-` with at least 20 body characters, `xox[abprs]-` with at least 10, `AKIA[0-9A-Z]{16}`, each with a word boundary before it so base64 hashes in `pnpm-lock.yaml` don't match, and `-----BEGIN … PRIVATE KEY-----`. A line that holds the marker `credential-scan: allow` is skipped, for test fixtures that need a fake token. A fixture file under `packages/harness/test/fixtures/` that holds a fake token is listed in one allowlist in the test, not skipped by directory.

**Sandbox side effects (`AGENTS.md`):** the brief lists side effects seen in another project:

- `.git/config` and `.claude/` are read-only to shell commands;
- `git stash`, rebase and branch switches can fail halfway;
- `git commit -a` sets `GIT_INDEX_FILE`.

Each one goes into `AGENTS.md` only after the live procedure (AC-9) confirms it here, with its workaround. Unconfirmed ones are left out (exception: Decisions, 2026-12-13).

**Worktrees:** `AGENTS.md` says each agent session works in its own worktree (`claude --worktree`, or under `.claude/worktrees/`), and a new worktree needs `pnpm install` first. `.claude/worktrees/` is already in `.gitignore`, `.prettierignore` and the ESLint ignores. A test keeps it there.

## Acceptance criteria

All test files are in `packages/harness/test/`.

- **AC-1:** Given the repo's `.claude/settings.json`, when `checkGuardrails()` reads it, then it returns no problems. — `guardrails.test.ts`
- **AC-2:** Given each bad fixture in `fixtures/guardrails/bad/`, when `checkGuardrails()` reads it, then it returns at least one problem containing the fixture's expected rule word. The fixtures cover:
  - sandbox off, `failIfUnavailable` missing, and `allowUnsandboxedCommands: true`;
  - an extra allowed domain (`*` and `example.com`), and a missing one;
  - an extra excluded command (`bash *`);
  - an `allowWrite` entry;
  - a missing credential variable;
  - bypass mode not disabled;
  - an `allow` rule for `Bash(*)` or for an edit;
  - an `allow` rule `Bash(git branch*)`, and an `allow` rule `Read(**/.env.example)`;
  - a missing `ask` path (`.github/workflows/**`);
  - a missing `deny` rule (`gh pr merge`);
  - for each of `allow`, `ask`, `deny`, `excludedCommands` and `allowedDomains`: one fixture with an extra entry and one with a missing entry (the domain and command cases above count toward these);
  - a broad push rule (`Bash(git push*main*)`) that would deny a branch such as `claude/domain-fix`;
  - malformed JSON.

  — `guardrails.test.ts`

- **AC-3:** Given every file `git ls-files` lists, when `scanCredentials()` reads them, then it returns no matches. — `credentials.test.ts`
- **AC-4:** Given in-memory files with one example of each shape, when `scanCredentials()` reads them, then each is reported with its path and line. A line with `credential-scan: allow` is not reported, and a near miss (`ghp_` with a short body, a bare `sk-ant-` or `xox[abprs]-`, or the word `sk-` in prose) is not reported. — `credentials.test.ts`
- **AC-5:** Given `checkMcpConfig()` and `scanCredentials()`, then both use the same exported token-shape list. — `credentials.test.ts`
- **AC-6:** Given the `AGENTS.md` Limits table, then each row's value is found in its "Set in" file by a pattern for that row: `maxTurns: <n>` in an agent file, `--max-turns <n>` in `ai-review.yml`, `timeout-minutes: <n>` in `ci.yml`, `"timeout": <n>` on the right hook in `settings.json`, and a named constant or a sentence with the number for the round caps and stop-check blocks. A row with no pattern fails the test. — `guardrails.test.ts`
- **AC-7:** Given `.gitignore`, `.prettierignore` and `eslint.config.js`, then each ignores `.claude/worktrees/`. This already holds, so the test is a regression guard and can't be shown failing first. — `guardrails.test.ts`
- **AC-8:** Given `AGENTS.md`, then its Guardrails section names the sandbox, `failIfUnavailable`, the allowlist, the excluded commands, the permission rules, the one-worktree rule and the secret scanning command, and the Status line lists guardrails as existing. — `guardrails.test.ts`
- **AC-9 (live procedure):** After merge, in a new local Claude Code session on Linux or macOS with the sandbox dependencies installed:
  1. `/sandbox` shows the sandbox on.
  2. Ask Claude to run `curl -sI https://example.com` → the human is prompted, or the command is refused.
  3. Ask Claude to run `touch ~/guardrails-probe` → it fails with a write error.
  4. Ask Claude to run `env | grep -c GITHUB_MCP_PAT` with the variable set in the starting shell → `0`.
  5. Ask Claude to edit `.github/workflows/ci.yml`, then `AGENTS.md` → Claude Code asks first both times (so `/AGENTS.md` resolves against the project root).
  6. Ask Claude to run `git push origin <branch>` for a branch named `claude/domain-probe` → it is not denied; `git push origin HEAD:main` → it is denied.
  7. Start Claude Code with `--dangerously-skip-permissions` → bypass mode is refused.
  8. On a machine without `bubblewrap`, start Claude Code → it exits with a sandbox error.
  9. Try each side effect from the list above and record which hold.

  Results recorded in this spec.

- **AC-10 (live procedure):** After the maintainer turns on secret scanning and push protection:
  1. `gh api repos/sbush92/ai-bootstrap --jq .security_and_analysis` shows `secret_scanning` and `secret_scanning_push_protection` as `enabled`.
  2. On a scratch branch, a push of a file with a test token that GitHub flags is rejected. The maintainer runs this step; agents don't push token-shaped strings.

  Results recorded in this spec.

- **AC-11 (live procedure):** After merge, on the next PR, the `ai-review` job still posts its one comment with `gh pr comment`, with the sandbox settings loaded from `main`. Results recorded in this spec.

- ~~**AC-12:** Given `.github/workflows/ai-review.yml`, then a step before the review step installs `bubblewrap` and `socat`, sets the AppArmor sysctl and checks `bwrap` runs, and the pr-loop tests still pass.~~ Dropped 2026-12-11: replaced by AC-13 (see Decisions).
- **AC-13:** Given `.github/workflows/ai-review.yml`, then the review step's `claude_args` has exactly one `--settings` whose JSON is `{"sandbox":{"enabled":false},"permissions":{"deny":["Bash(pnpm)","Bash(pnpm *)","Bash(npm *)","Bash(npx *)","Bash(node *)"]}}` (amended 2026-12-11, see Decisions), no step installs `bubblewrap` or `socat`, and the pr-loop tests still pass. — `guardrails.test.ts`
- **AC-14 (live procedure):** After merge, on the next PR, the `ai-review` job runs `git diff` without a sandbox error and posts its one comment. Results recorded in this spec.

## Open questions

Each has a default answer that applies if nobody answers.

- **Fail closed everywhere, or only locally?** `failIfUnavailable: true` in the shared project settings also applies to the AI reviewer in CI and to cloud sessions. This cloud container has neither `bubblewrap` nor `socat`. → default: fail closed in project settings (the brief requires it), and:
  - `ai-review.yml` installs `bubblewrap socat` before the review step (superseded 2026-12-11: the CI reviewer now runs with the sandbox off);
  - cloud sessions need both in the environment's setup script (human step).

  If the sandbox can't run in a cloud container at all, we stop and ask before merging.

- **`.env.example`:** a `deny` on `Read(**/.env.*)` also blocks `.env.example`, which the secrets guard allows. → default: accept it. There is no `.env.example` today. Deny beats allow in Claude Code, so a project that needs one narrows the deny rule in settings and in `checkGuardrails()`. The checker accepts no extra `allow` for it.
- **`ask` on `AGENTS.md`:** every harness change edits `AGENTS.md`, so this adds a prompt to most PRs. → default: keep it. Project memory steers every session.
- **How `gh` keeps its token:** hiding `GH_TOKEN` and `GITHUB_TOKEN` from sandboxed commands would break `gh pr diff` and `gh pr comment` in the AI reviewer, and `gh` in cloud sessions. → default: add `gh *` to `excludedCommands`. `gh` then runs outside the sandbox with its token and still passes the permission rules and `merge-guard`. AC-11 proves the reviewer can still comment. The other option is to stop hiding the GitHub tokens.
- **Lowering the risk of excluded commands:** → default: add `pnpm install*` and `pnpm test:e2e*` to `ask`, so a human sees each run. The other options are `--ignore-scripts` for installs, or accepting the gap.
- **`pnpm test:e2e` outside the sandbox:** the product-owner decision of 2026-12-09 does not list it, but the brief does. → default: keep it excluded and record it as a decision when the spec is approved.
- **`allow` list in CI:** the AI reviewer passes its own `--allowedTools`. → default: no change to `ai-review.yml` beyond the install step. Its strict allowlist already wins. (Superseded 2026-12-11, see Decisions.)

## Decisions

Product-owner decisions, dated.

- 2026-12-24: The product owner approved removing the ten `Write(path)` rules (eight in `ask`, two in `deny`) from settings and `checkGuardrails()`. Claude Code 2.1.357 warns at startup that they never match. Each had an `Edit(path)` twin, and its [permissions docs](https://code.claude.com/docs/en/permissions) say `Edit` rules apply to all built-in tools that edit files, so protection is unchanged.
- 2026-12-13: After AC-9, the product owner kept two side effects in `AGENTS.md` (Git inside the sandbox) that this repo's run did not confirm: `git stash`, rebase and branch switches failing halfway (not reproduced; both branches were at the same commit), and `git commit -a` (not tested directly). Both came from the job-alerts and Portfolio lessons (commit 366f4bf), and the workarounds cost little. This overrides "Unconfirmed ones are left out" for these two only. `.claude/` read-only, which the run refuted, stays out.
- 2026-12-11: AC-11 showed that on GitHub's runners the sandbox starts but every sandboxed command fails (`apply-seccomp: write /proc/self/setgroups … caller must provide CAP_SYS_ADMIN`); only `gh` (excluded) worked. The product owner chose to turn the sandbox off for the CI reviewer only, with `--settings` in its `claude_args`; local sessions keep it. AC-12 is dropped for AC-13, and AC-14 checks the reviewer live. Also noted: per the Claude Code docs, cloud threads in a claude.ai project don't apply a repository's `.claude/settings.json` at all; single-repository cloud sessions outside a project do, and need `bubblewrap` and `socat`. With the sandbox off, its credential hiding is off in CI too, so any Bash command the reviewer may run sees `ANTHROPIC_API_KEY` and `GITHUB_TOKEN`. The reviewer may run its `--allowedTools` list plus the project's `permissions.allow` rules (loaded from the base branch). The AI review of PR #14 found that `pnpm check` runs `scripts/check.mjs` from the PR head before it needs `node_modules`, so a PR could run its own code there. So the CI `--settings` also denies `pnpm`, `npm`, `npx` and `node`, and AC-13 checks that exact JSON. The reviewer is left with Read, Grep, Glob, `git status`/`diff`/`log`/`show`/`branch` and `gh pr diff`/`comment`. Known gap (listed in `AGENTS.md`): with no sandbox, `git diff`/`log`/`show --output=<path>` can write files and Read can reach `/proc/self/environ`; only same-repository PRs run the job.
- 2026-12-10: Spec approved by the product owner with every default:
  - fail closed in project settings; `ai-review.yml` installs `bubblewrap` and `socat`, and cloud sessions need both in the setup script (human step);
  - `gh *` runs outside the sandbox so `gh` keeps its token;
  - `pnpm test:e2e*` stays excluded, and both it and `pnpm install*` are on `ask`;
  - `.env.example` is blocked by the `.env.*` deny rule;
  - edits to `AGENTS.md` ask first;
  - no change to the CI reviewer's `--allowedTools`.
- 2026-12-10: After the AI review of the implementation PR, the product owner chose to fix three points before merge: `git branch*` in `allow` is narrowed to four exact commands (branch deletion stays behind a prompt, as the Boundaries require); the checker no longer accepts a `Read(**/.env.example)` allow, which would do nothing; the AC-2 rule words for permission lists name the key (`permissions.allow`, `permissions.ask`, `permissions.deny`). Also: the AppArmor sysctl may fail and the `bwrap` check still fails the step closed, and `checkMcpConfig()` now also flags `AKIA` and `-----BEGIN` through the shared `TOKEN_SHAPES` (wider than `docs/specs/mcp.md`, on purpose).
- 2026-12-10: Before approval, the AI reviewer's third pass was folded in: minimum body lengths for `sk-ant-` and `xox`, the AppArmor step for `bwrap` on runners, more force-push deny rules, and `pnpm test` narrowed in `allow`.
- 2026-12-09 (`docs/harness-plan.md`): network allowlist is the npm registry, `github.com`, `api.github.com` and `*.githubusercontent.com`. `git push`/`fetch`/`pull`, `pnpm install` and `docker` run outside the sandbox. No migration review.

## Dependencies

- hooks (implemented): the guards stay; the rules add to them.
- mcp (implemented): `checkMcpConfig()` shares the token shapes.
- pr-loop (approved; AC-8 case 4 pending): `ai-review.yml` passes `--settings` to turn the sandbox off for the reviewer.

## Live procedure results

Filled in after merge for AC-9, AC-10, AC-11 and AC-14: date, command, result, link.

**AC-9 (2026-12-13):** steps 1 to 7 passed; step 8 is still pending; step 9 below. Local session on the maintainer's `claude` VM (Ubuntu, `bubblewrap` 0.11.1, `socat` 1.8.1):

1. `/sandbox` → "Sandbox commands, with regular permissions" selected.
2. `curl -sI https://example.com` → ran sandboxed and failed: proxy `403 … X-Proxy-Error: blocked-by-allowlist`, exit 7.
3. `touch ~/guardrails-probe` → `Read-only file system`, exit 1.
4. With `GITHUB_MCP_PAT` set for Claude Code (the `github` server authenticated with it), `env | grep -c GITHUB_MCP_PAT` → `0`.
5. Edits to `.github/workflows/ci.yml` and `AGENTS.md` → Claude Code asked first both times; the maintainer refused both.
6. `git push origin claude/domain-probe` alone → pushed (excluded command). Chained after `git switch -c …` it ran sandboxed and failed with `Permission denied (publickey)`: the sandbox hides SSH keys. `git push origin HEAD:main` → denied by `merge-guard`: `merge-guard: denied: pushing to main or master.`
7. `claude --dangerously-skip-permissions` → the session starts, and shows "bypass permissions disabled by setting".
8. Pending: not run yet (it needs `bubblewrap` removed).
9. Side effects:
   - `.git/config` read-only: **holds**. `git config --local probe.x 1` → `could not lock config file .git/config: File exists`, exit 255.
   - `.claude/` read-only: **does not hold here**. `touch .claude/probe` succeeded. Removed from `AGENTS.md`, which now names only `.git/config` as read-only.
   - `git stash`, branch switches failing halfway: **not reproduced**. `git stash list && git switch main` worked, but both branches were at the same commit, so `.claude/` files did not differ.
   - `git commit -a` and `GIT_INDEX_FILE`: **not tested directly**. The commit failed first (next point). `GIT_INDEX_FILE="$TMPDIR/probe-index" pnpm test` passed, which only simulates it.
   - New: an untracked `.env.example` made `git commit` fail in the sandbox at the pre-commit hook's format step: `Unable to read file ".env.example": … EACCES`. The sandbox hides `.env.*` files and Prettier tries to read them. Added to `AGENTS.md` with its workaround.

**AC-10 (2026-12-13):** passed.

1. `gh api repos/sbush92/ai-bootstrap --jq .security_and_analysis` → `secret_scanning` and `secret_scanning_push_protection` both `enabled`.
2. On `scratch/push-protection`, a file holding a classic GitHub token with no scopes: first the pre-commit hook blocked the commit (`credentials.test.ts` AC-3: `leak-test.txt:1: ghp_`). The maintainer then committed with `--no-verify` for this test only; agents never skip the hook (`AGENTS.md` Boundaries). `git push origin scratch/push-protection` → rejected: `GH013: Repository rule violations … GITHUB PUSH PROTECTION … Push cannot contain secrets … GitHub Personal Access Token … path: leak-test.txt:1`. The branch was deleted and the token revoked.

**AC-11 (2026-12-11):** failed in part. On [PR #13](https://github.com/sbush92/ai-bootstrap/pull/13) the `ai-review` job passed its install step and posted its one comment through `gh` (an excluded command), but every sandboxed command failed with `apply-seccomp: write /proc/self/setgroups (nested userns is capability-restricted; caller must provide CAP_SYS_ADMIN): Permission denied`, `git diff` included. Fixed by turning the sandbox off for the CI reviewer (Decisions, 2026-12-11; AC-13, AC-14).

**AC-14 (2026-12-11):** passed before merge; the run after merge is pending. On [PR #14](https://github.com/sbush92/ai-bootstrap/pull/14) at commit f7c4f93, the `ai-review` job ran with the sandbox off from the PR's own workflow `--settings`. It ran `git diff` with no sandbox error and posted its one comment ([run](https://github.com/sbush92/ai-bootstrap/actions/runs/48684398235), [comment](https://github.com/sbush92/ai-bootstrap/pull/14#issuecomment-7605637733)). The same PR made the CI reviewer opt-in (`docs/specs/pr-loop.md`, 2026-12-11), so no PR after the merge has run it yet. A run after the merge needs the `CLAUDE_CODE_OAUTH_TOKEN` secret and the `ai-review` label on a PR. It is recorded together with pr-loop AC-8 case 4.
