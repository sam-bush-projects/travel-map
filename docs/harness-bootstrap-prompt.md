# Prompt: build an AI-led development harness for this repository

You are setting up an **AI-led development harness** in this repository. A harness is the set of files, checks, agents and rules that lets an AI coding agent plan, build, test and verify changes safely. The goal is to make the repository the agent's whole world: everything the agent needs lives in the repo and runs with one command, and a human stays in control of the one irreversible step (merging).

This prompt describes a harness that was built and tested in two repositories (TypeScript projects using Claude Code and GitHub), and is updated by their retros. Version 2.5, 2026-12-25: see `docs/retros/2026-W50.md` in `sbush92/ai-bootstrap` for what changed and why in 2.1 and 2.2 (2.1 adds lessons from the other two projects' PR history; 2.2 adds vertical slices); `docs/specs/slice-sizing.md` for 2.3 (slices sized by shape first, with size signs and a line target with a hard cap); `docs/specs/session-per-slice.md` for 2.4 (one session per slice, ending at a handoff file); and `docs/specs/grill-me.md` for 2.5 (a planning interview that ends in an agreed brief). That repository is a worked example of every layer; read it when a layer is unclear. **Don't copy it file for file.** Learn what each layer is for, then design each layer for this repository's language, tools, size and risks. Where this prompt names a tool (pnpm, Vitest, ESLint, husky, Drizzle), use this repository's equivalent.

---

## 0. How to work

These rules apply to every step below.

1. **Discover before you build.** Read the repository first: README, build files, CI, tests, existing agent files (`CLAUDE.md`, `AGENTS.md`, `.claude/`, `.cursor/`, `.github/`). Write down the stack, the commands that already exist, how long they take, and what is missing.
2. **Pair with the human.** Build the harness one layer at a time. For each layer:
   - write a short spec;
   - ask the human to approve it, with concrete options and a recommended default;
   - write failing tests, implement until they pass, then review.
   Don't build the next layer until the current one is approved and merged.
3. **Ask, don't guess, when a decision changes scope or safety.** Examples: who reviews PRs, which hosts the sandbox may reach, whether CI may run an AI reviewer, what counts as a production credential. Offer 2–4 options with a recommended default.
4. **Never do the human's irreversible steps.** Agents never:
   - merge, approve PRs or enable auto-merge;
   - force-push or push to the default branch;
   - add the label that marks a database migration as reviewed;
   - read or print secrets.
   Commit, push and open PRs only when the human asks.
5. **Report honestly.** For each step, say what you ran and what the result was. Name skipped checks and anything a human must do by hand: create a label, add a secret, change a ruleset, install a package. Put those under "Risks" in the PR, **and** in the setup ledger (Layer 0), which outlives the PR.
6. **One decision per question.** Each question names the exact step it approves ("commit and open the PR", "apply the plan"), offers 2–4 options and recommends one. An answer to one question never approves another step. Bundle routine approvals only where the human agrees to it (for example "approve the plan and open the PR when the check passes").
7. **Keep changes small.** One slice per PR: a thin end-to-end part of a spec, not a whole layer. Leave unrelated fixes for their own PR.
8. **Keep state in the repo.** A layer can outlive one session or usage window. The spec, the branch and the PR must hold enough state that "continue" is all a new session needs. Use one session per task or slice. A building session ends at a handoff file, `docs/handoffs/<slug>.md`: the approved plan, a slice status table and the next session's start line. A new session starts from that start line and the handoff, with no new plan approval.
9. **Close a layer before starting the next.** A layer is done when its PR is merged, its live procedures are recorded (or listed on the ledger with a reason), and its human setup is verified. Unverified setup piles up silently.

---

## 1. The layers to build

Build them roughly in this order. Each layer below lists its **purpose**, **what to build** and the **lessons learned** the first time round. Turn the lessons into rules or tests from the start.

### Layer 0: Setup ledger and the human's first steps

**Purpose:** the human-only steps (repository settings, secrets, machine setup) get done, and stay done. In the first build, every layer listed its human steps under its PR's Risks. Once the PR merged, nobody saw them again: four days later the branch ruleset, secret scanning and the template flag were still wrong or missing.

**Build:**
- `docs/setup.md`, a **ledger** of every human-only step. One row each: the exact command for the human, a verify command anyone can run, and the state as last verified, with a date. Sections:
  - repository settings: branch ruleset, secret scanning and push protection, required secrets (names only), labels, workflow state, template flag;
  - machines and sessions: toolchain on the bare `PATH`, sandbox dependencies, version-manager links, MCP tokens;
  - pending live procedures, one row per criterion, with what each needs.
- A rule in `AGENTS.md`: a PR that adds a human step or leaves a live procedure adds its ledger row.
- Ask the human to do the repository-settings rows that don't depend on later layers **now**, before Layer 1. Verify each with its command and record the result.
- Apply settings from files in the repo with `gh api` (for example the ruleset JSON), not through the GitHub UI. The UI is easy to leave half-saved, and nothing compares it with the file. To replace a ruleset made in the UI, `PUT` the file to `rulesets/<id>`.
- If the repository is a template: mark it as one (`is_template`), and write the "start a new project from this template" steps in `README.md`: what to create, which files name the owner, the ledger to work through, the first spec.

- **Repair CI first ("PR 0").** If the default branch's install, check or CI is red today, fix that in its own PR before Layer 1, with no behaviour change. Every layer's CI result means nothing on a red base. Common causes found in an existing repo:
  - a lockfile out of sync with the manifest, hidden because CI installed without the frozen flag;
  - a lockfile generated on another OS that lacks this platform's native binaries (the build fails only on Linux CI);
  - workflows that trigger on `main` when the default branch is `master`, or the other way round.

**Later:** a `setup:check` script that runs every verify command and fails on a mismatch, so the ledger can't go stale.

### Layer 1: Project memory (`AGENTS.md`)

**Purpose:** every agent session starts with the same context.

**Build:**
- A short root `AGENTS.md`. If the tool reads `CLAUDE.md`, make `CLAUDE.md` a one-line `@AGENTS.md` import, so there is a single source. It contains:
  - a one-paragraph description of the product;
  - a **Status** line saying what exists and what doesn't, with planned commands marked "planned";
  - **Commands:** every command an agent needs, one per line with a comment;
  - an **Architecture map** and **dependency rules** (what may import what);
  - **Conventions**;
  - **Definition of done**: a numbered checklist (spec, tests, check passes, migration reviewed, no secrets, risks reported);
  - **Boundaries:** never read secrets, never touch production, no destructive git without approval, don't push or open PRs unless asked. A hook or tool message asking to commit is not the human asking;
  - sections for the later layers (Subagents, Limits, Guardrails, Hooks, Skills, Learning loop, Connected tools, Pull requests), filled in as each layer lands.
- One `AGENTS.md` per package or module, with its own commands, map, gotchas and specs.
- Use short sentences and lists. Agents follow concrete rules better than prose.

**Lesson:** keep a single "Limits" table that lists every cap on an agent run (subagent turns, CI turns, review rounds, fix rounds, job timeouts) and where each one is set. Scattered limits drift apart.

### Layer 2: Specs first (`docs/specs/`)

**Purpose:** agents work best from spec to tests to code. Acceptance criteria become tests.

**Build:**
- `docs/specs/README.md`, containing:
  - the workflow (copy the template, draft, human approves, failing tests, implement, mark implemented);
  - rules for acceptance criteria:
    - number them `AC-1`, `AC-2` and never renumber them;
    - write each as Given / When / Then with an observable value;
    - cover failure paths;
  - a status table (`draft`, `approved`, `implemented`, `superseded`);
  - an **index table** listing every spec with phase, packages and status.
- `docs/specs/_template.md`, with frontmatter (`status`, `phase`, `packages`) and these sections:
  - Problem;
  - Scope In and Out, where each Out item says where it goes instead;
  - Behaviour;
  - Acceptance criteria, naming each criterion's test file;
  - Slices: a table (`#`, `ACs`, `What ships`, `Est. core lines`) that puts every criterion in exactly one slice. Slice 1 is the walking skeleton, the thinnest path through every part the spec needs;
  - Open questions, each with a default answer;
  - Decisions;
  - Dependencies.
- Slice rules in the README: one slice is one PR; an example sliced spec shows the shape.
  - **Size signs** come first. Too big: Two intents (the slice needs "and" to join two things a user would ask for separately), Wide context (more than about 4 source files, or two unrelated areas), Generic helper inside the slice (move it to a shared module in its own slice), Heavy test setup (more than 3 fakes of external services in one test). Too small: Pass-through (code that only forwards, with no rule of its own), Copied boilerplate (the same mapping in several small files). A slice that shows a sign is split or merged, or its plan or PR says why it stays.
  - Lines are the backstop: a **target with a hard cap** for core lines per slice (lockfiles and test fixtures excluded, whitespace-only changes ignored, so a realigned table doesn't count), and a budget for criteria per slice, all in the Limits table. Plan to the target; a built slice between target and cap says why it is one concern under the PR's Risks; over the cap it stops and the human decides.
- Name each test after its criterion, such as `it('AC-3: …')`, inside a `describe('<spec-slug>')`, so `grep "AC-3:"` finds the proof.
- **Only implement `approved` specs.** Every harness layer below also gets its own spec.

**Lessons:**
- A criterion that only a human can check (a live CI run, a GitHub setting) is a "live procedure". The spec gives the exact commands to run and the expected output. After merge, the agent records the results in the spec and the index shows it as "approved (AC-n pending after merge)" until they're in.
- Every pending live procedure gets a row on the setup ledger with what it needs (a local session, a token, a setting). In the first build, six of them were still pending when the harness was "finished", because most needed a local session the cloud build never had. Plan where each one will run when you write it.
- Record each product-owner decision in the spec's Decisions section, with the date.

### Layer 3: Fast feedback (one check command)

**Purpose:** the agent loop only works if checking a change is cheap and the same everywhere.

**Build:**
- **One command** (for example `pnpm check`, `make check` or `just check`) that runs formatting, lint, typecheck and unit tests, cheapest first, and stops at the first failure. Target: about a minute on a warm machine.
- New modules or packages are picked up automatically, with no root config change.
- A **pre-commit hook** that runs the check. Tell agents never to skip it with `--no-verify`.
- **CI** runs the same command on every PR and on pushes to the default branch:
  - with a frozen lockfile;
  - with the language version pinned in the repo (`.nvmrc`, `.python-version`, `rust-toolchain`).
- Pin the toolchain versions.

**Verify with a throwaway module, one failure at a time.** For each of format, lint, typecheck and test: break that one step, run the check, confirm it exits non-zero and names the file, then delete the module. Also confirm that a commit with a broken file staged is blocked. Record the results, timings included, in the spec.

**Lessons:**
- Make sure the check's toolchain can be found by the pre-commit hook and by any shell the agent's sandbox starts. Hooks get a bare PATH without your shell profile.
  - For version managers (fnm, nvm, pyenv, asdf): link the active `node` and package manager into a directory already on PATH, such as `~/.local/bin`, or have the hook launcher find them.
  - Otherwise the hook fails with "command not found", and the human ends up running every commit.
- If the package manager checks that installed dependencies match the workspace before running scripts, a new package needs an install first. Write that into `AGENTS.md`.

### Layer 4: Test pyramid

**Purpose:** agents check their work at the lowest level that proves it, and never touch live sites or services.

**Build:**
- Tiers, each with a filename convention, a command and the place it runs:

  | Tier | Command | Runs in |
  | --- | --- | --- |
  | unit | the check command | pre-commit, CI |
  | fixture (saved inputs, no network) | the check command | pre-commit, CI |
  | integration (local database or queue in Docker) | separate command, for example `test:int` | CI |
  | end-to-end (browser) | separate command | CI |

  Document the tiers in `docs/testing.md` with a "pick the lowest tier that proves the criterion" rule.
- A **network guard** in unit tests: any request to a non-local host fails the test.
- A **fixture format and loader**, if the product processes external inputs (pages, files, API responses), plus an integrity test that runs in the check. Seed it with a few hand-written fixtures.
- Local services in `docker compose`, with non-default host ports so they don't clash.

**Lesson:** tests that spawn git or repo scripts must clear inherited environment variables (`GIT_*`, and CI event variables such as `GITHUB_EVENT_NAME`, `GITHUB_EVENT_PATH` and `GITHUB_OUTPUT`). Git exports `GIT_DIR` and `GIT_INDEX_FILE` to hooks, and always does so in linked worktrees. Without the cleanup, tests' temporary repos act on the real repository and fail only under `git commit`. Write one shared `cleanEnv()` helper and use it everywhere.

**Lesson:** when a tool's install step fails or times out in CI (a browser for end-to-end tests, a native toolchain), first check whether the runner image changed under it. `ubuntu-latest` moves to a new Ubuntu release, and a pinned tool may not support it yet. Bump the tool before raising timeouts or adding caches: in the first build, a cache and a longer timeout fixed nothing, and the upgrade fixed it at once.

### Layer 5: Subagents (`.claude/agents/`)

**Purpose:** split the work so each step has a narrow job. A reviewer that doesn't see the author's reasoning catches more.

**Build four agents.** Each has frontmatter for `name`, `description`, `tools`, `model` and `maxTurns`, and a body with Inputs, Steps, Never, Stop-and-report-if and a Report format.

| Agent | Access | Job |
| --- | --- | --- |
| `planner` | read-only | Gets the approved spec path. Returns a plan with files, order, risks and an **AC → test map**. In the first phase, a human approves the plan. |
| `test-writer` | edits only test and fixture files | Writes failing `AC-n:` tests and shows that they fail. |
| `implementer` | edits source | Makes the tests pass until the check command is green. **Never edits tests, fixtures or acceptance criteria.** Stops and reports a test it believes is wrong. |
| `reviewer` | read-only | Gets **only** the spec path and the base ref, never a summary, the plan or the author's reasoning. Reads the diff itself. Reports blocking, should-fix and nit findings, plus an AC → proving-test table, with MISSING where a criterion has no test. |

**Rules for the main session:**
- Run the agents in order. Subagents never start other subagents.
- Send blocking findings back to the implementer, or to the test-writer for test gaps.
- **After 2 review rounds that still have blocking findings, stop and ask a human.**
- When an agent hits `maxTurns`, treat its output as partial: report and ask before going on.
- Verify agent reports yourself, for example by running the check. A report is a claim, not proof.

**Add a harness test** that parses every agent file and checks its frontmatter, tools, read-only status and turn caps. Config files drift; tests stop the drift.

### Layer 6: Skills (`.claude/skills/<name>/SKILL.md`)

**Purpose:** turn recurring work into one reliable procedure.

**Build:**
- One skill per repeatable task, each with a `description` that says when to use it. Good first skills:
  - `grill-me`: an interview in rounds, each question with a recommended answer, ending in a one-page brief the human agrees to. A new idea starts with it, unless the human says skip. A brief is not an approved spec.
  - `write-spec`: a draft spec from the template, starting from an agreed brief when there is one. For a new idea with no brief, it runs `grill-me` before it writes the spec. A human approves the spec.
  - `open-pr`:
    1. Run the check and the in-session reviewer (spec path and base ref only); fix blocking findings. Fix should-fix findings too, or list each one left under the PR's Risks with a reason.
    2. Add any new human step to the setup ledger.
    3. Update the handoff (the slice's row and the next session's start line), then branch and commit.
    4. Write the PR body from the template and open the PR.
    5. Hand over the PR link and the CI state at that moment, then end the session. Never watch CI.
    6. A red check is a new session's task. It reads the handoff, the PR and the failing log, and does one fix round: at most 2 rounds, then ask a human. Mark the PR draft while fixing.
    7. Hand the merge to a human.
  - `add-migration`, if the project has a database: a generated migration, flagged for human review.
  - `retro`: see Layer 11.
  - One skill per domain-specific recurring task, such as adding a parser or an endpoint.
- Each skill has Read first, Steps, Never, Stop-and-report-if and Report sections.
- Add a harness test that checks every skill has the required sections and that the files it names exist.

**Lessons:**
- Skills should tell the agent to give the human the **exact commands** for any step only a human can do.
- Skills should list required human setup (secrets, labels, settings) under the PR's Risks section.
- End the session after opening the PR. Never poll, watch or sleep on CI in a building session. Read the CI state once, hand over, end.

### Layer 7: Hooks (`.claude/settings.json` plus `.claude/hooks/`)

**Purpose:** enforce rules the agent might forget, at the moment it acts.

**Build:**

| When | Hook | Behaviour |
| --- | --- | --- |
| Before Read, Edit, Write, Grep and Bash | **secrets guard** | Denies access to `.env` and `.env.*` files, except `.env.example`. Covers paths, Grep globs, and Bash commands that name a secrets file directly, through quoting, through brace expansion, or through dot-file globs that could match one. Fails closed: any internal error blocks the call. |
| Before Bash | **merge guard** | Denies `gh pr merge`, auto-merge, `gh pr review --approve`, merge API calls, pushes to the default branch, force-pushes, and adding the migration-reviewed label. Give each kind of denial its own message, and allow read-only commands such as listing labels. |
| After Edit and Write | **after-edit** | Formats the file, then typechecks its package. Returns errors as `file:line` with the error code, so the agent fixes them right away. |
| On Stop | **stop-check** | If the tree has uncommitted changes, runs the check command. Blocks the stop **once** on failure, then allows it with a warning, so it can't loop forever. |

- Run every hook through one **launcher script**. Hooks start in a bare `/bin/sh` without the user's profile, so the launcher must find the right language runtime itself, through the version manager and the pinned version. If the launcher can't find the runtime, the fail-closed secrets guard blocks *every* tool. Document the unlock command (for example, renaming `settings.json`).
- Write a large hooks test suite with fixtures for every deny and allow case, including false positives. Every false positive you find (`jq '.field[]'`, `--template '{{.x}}'`) becomes an allow test.
- Hooks prevent accidents. They are not a security boundary. Say so in the spec.

### Layer 8: Connected tools (MCP, `.mcp.json`)

**Purpose:** the agent checks facts instead of guessing.

**Build:** read-only servers only.
- **GitHub:** issues, PRs and CI runs. Use a fine-grained, read-only token scoped to this repository, set in the user's own shell and never in a file. Set a read-only header and limit the toolsets. Writes stay with the `gh` CLI, only when asked.
- **Database:** connect as a SELECT-only role, in restricted mode, local database only. Add an idempotent script that creates the role.
- **Browser** (Playwright or similar): headless, a throwaway profile, local origins only.
- **Error tracking** (Sentry or similar): defer until the apps send errors.

Add a harness test that parses `.mcp.json` and checks each server's read-only settings.

**Lesson:** tell humans to load tokens with `read -rs TOKEN && export TOKEN`, never in `~/.bashrc` or shell history.

### Layer 9: Pull-request loop

**Purpose:** agents do the work, CI and an AI reviewer check it, and a human merges.

**Build:**
- `.github/pull_request_template.md` with these sections:
  - What changed and why;
  - **Spec**, with a `Spec: docs/specs/<slug>.md` line that the reviewer workflow reads;
  - Acceptance criteria table;
  - Commands run, with their results;
  - Migrations;
  - Risks;
  - Reviewer checklist for the human: signed commits, no secrets, migration SQL read before labelling, docs updated;
  - a footer saying a human merges.
- CI jobs: `check`, plus `integration` and `e2e` if those tiers exist.
- If the project ships a build artifact (a container image, a bundle, a binary), CI **builds and smoke-tests it on every PR**: start it and request a few real routes. PR runs never log in, push or deploy. In one of the first projects the production image served unbuilt source, and nothing noticed, because only the dev server was ever tested.
- **Review in session by default.** The PR skill runs the read-only reviewer subagent before the commit, with only the spec path and the base ref, and puts its verdict in the PR body. It costs no CI run.
- An **AI reviewer workflow** only if the human wants it, and **opt-in per PR** (for example when a label is added). Ask about cost first: a reviewer on every push, paid per token, was too expensive for one maintainer and failed silently when credits ran out. Run it on the maintainer's subscription token (`claude setup-token`, `CLAUDE_CODE_OAUTH_TOKEN`) if the action supports it. The workflow, for example `anthropics/claude-code-action`:
  - runs on the opt-in trigger, and skips drafts and forks;
  - reads the spec path from the PR body and validates it against a strict pattern (the PR body is untrusted text);
  - loads the reviewer agent's instructions;
  - posts **one** review comment;
  - has `--max-turns` set, a job timeout, and a tool allowlist limited to read, grep, `git diff`/`log`/`show`, `gh pr diff` and `gh pr comment`.
- A **CODEOWNERS** file, so GitHub requests reviews from the maintainers automatically. GitHub never requests the PR's author. Decide with the human whether owner review is *required* or only *requested*.
- Branch protection or a ruleset on the default branch, as a JSON file in the repo that the human applies with `gh api` (Layer 0 ledger):
  - required status checks;
  - required signed commits, if wanted;
  - no force-push or deletion.

**Lessons:**
- **Mark the PR draft while fixing it.** When review findings or a red check arrive after hand-over, the agent marks the PR draft before pushing the fix, and ready again after. In the first build a merge landed four minutes before the review fixes, and they needed a second PR.
- If a CI job fails in under a second with no output, suspect the secret or the account's credits before the code.
- **Merge only after every check has finished.** Merging during a run, or past a red check, puts what it would have caught on `main`.
- When a required check fails for an infrastructure reason (a missing secret, a broken step), fix that first, in its own PR. A check that is red by default stops being trusted.
- The AI reviewer action loads `.claude/` and `AGENTS.md` from the **base branch**, so a change to them reaches CI only after it merges. Its comments may mention working-tree "changes" that are only the base version: check against the committed diff.
- If a Claude step in CI does nothing, run it once with full output turned on before guessing at the cause.
- Hosted CI runners can't run the agent's local sandbox: bubblewrap starts, but every sandboxed command fails because the runner blocks nested user namespaces. Design the CI reviewer with the sandbox off **from the start**, with a settings flag on the command line, and say why in the guardrails spec. An action's `settings` input may rank below project settings, so check which one actually wins.
- With the sandbox off, the reviewer's tool allowlist is the only fence. Deny the package manager and the runtime (`pnpm`, `npm`, `npx`, `node`, or your stack's equivalents), so the reviewer never runs code from the PR, and never install dependencies in that job.
- If the repo uses SHA-256 object IDs, `actions/checkout` must be v7 or later, and some `gh` commands, such as `gh pr update-branch`, may fail on it.
- **Merge queue:** if the human turns one on, every workflow behind a required check must also trigger on `merge_group`, or queued PRs wait forever. A check that reads PR data (labels, the PR number) needs a separate path for the queue event, which has none. Add the triggers in their own PR, merged before the queue rule. Queue a stacked PR only after its base has merged and been retargeted.
- **Should-fix findings don't disappear.** Fix them before hand-over, or list each one under Risks. Findings left only in a session were merged unread and needed a follow-up PR.
- A PR that adds or removes a language needs a human change to code scanning's language list (CodeQL default setup). List it under Risks and on the ledger.
- Commit signing: if the ruleset requires signed commits, set up signing once (an SSH signing key added on GitHub **as a signing key**, not only as an authentication key) and verify it on a test PR. Don't let anyone get used to an admin bypass.

### Layer 10: Guardrails

**Purpose:** limit the cost of a bad run.

**Build:**
- **Sandbox** for the agent's shell commands, for example Claude Code's `sandbox` settings with bubblewrap on Linux. It must **fail closed**, so a session won't start without it.
  - Writes are allowed only in the repo and the temp directory.
  - Network access is limited to an allowlist: the package registry and GitHub hosts. Any other host prompts a human.
  - **Excluded commands** that must run outside the sandbox go in a short, explicit list: docker, `git push`/`fetch`/`pull`, dependency install, integration and e2e tests, database migrate, dev server. They still go through permissions and hooks.
- **Permission rules:**
  - `allow`: routine read and check commands.
  - `ask`: edits to settings, hooks, agents, CI workflows and migrations.
  - `deny`: secrets files, the merge command, and any destructive database push command.
  - Turn bypass-permissions mode off.
- **Hide credential variables** (API tokens, OAuth tokens) from sandboxed commands.
- A **harness test that scans tracked files for credential shapes.** Turn on GitHub secret scanning and push protection in Layer 0, and verify them on the ledger.
- **Iteration caps:**
  - subagent `maxTurns`;
  - CI reviewer `--max-turns`;
  - 2 review rounds;
  - 2 CI fix rounds;
  - the stop-check blocks only once;
  - CI job timeouts of 10–15 minutes.
- **Migration review** (if there is a database): a required CI check fails any PR that changes migrations unless a human added a `migration-reviewed` label after reading the SQL. It also fails if an existing migration was edited or deleted. A push that adds or changes a migration after labelling removes the label. Agents never add the label: the merge guard denies it.
- **Test the sandbox on a real machine before the guardrails PR merges.** A cloud session may not load the repo's `.claude/settings.json` at all (claude.ai project threads don't), so a green build there proves nothing about the sandbox. On the first real machine:
  - Ubuntu 24.04 and later restrict unprivileged user namespaces through AppArmor, so `bwrap` fails and even `git status` fails in a sandboxed session. The human gives `bwrap` an AppArmor profile that allows `userns`. Put it on the ledger.
  - The sandbox shows unreadable placeholder files in the repo (`.bashrc`, `.profile`, `.idea`, `.vscode`, and several under `.claude/`). Add them to the formatter's and linter's ignore lists, or the check fails only inside the sandbox.
  - `failIfUnavailable: true` stops any session that lacks `bubblewrap` and `socat`, including a cloud environment's. Put the install line for its setup script on the ledger.
  - A `.claude/settings.local.json` can appear and pre-approve every MCP server. Ignore it in git and the formatter, and tell the human to delete it if they didn't make it.
- Document the sandbox's side effects in `AGENTS.md`. Typical ones:
  - `.git/config` and `.claude/` are read-only to shell commands. Create branches with `git switch --no-track -c <branch> origin/main`, and push with `git push origin <branch>` (no `-u`).
  - `git stash`, rebase, and switching to a branch whose `.claude/` differs fail halfway. Recover with `git reset -q` and `git restore .`. Park work by copying it to the temp directory.
  - Stage named files and commit with `git commit -F <file>`. Never use `git commit -a`, because it sets `GIT_INDEX_FILE`.
  - Merging a default-branch change to `.claude/hooks` or `.claude/skills` must be done by the human from their own shell.

**Lesson: one git worktree per agent session.** Parallel sessions in one checkout share uncommitted files and the current branch, so one session's branch switch or commit can carry another session's work. Have each session work in its own worktree (`claude --worktree`, or a worktree under `.claude/worktrees/`). If worktrees live **inside** the repo:
- add them to `.gitignore`;
- add them to the formatter's and linter's ignore lists. Otherwise the main checkout's linter scans full repo copies and fails, for example with typescript-eslint's "multiple candidate TSConfigRootDirs".

A new worktree needs a dependency install first.

### Layer 11: Learning loop

**Purpose:** the harness improves from its own mistakes as the project grows.

**Build:**
- A read-only **collector script**, for example `retro:collect --since YYYY-MM-DD`. Through `gh`, it summarizes the week's merged PRs:
  - commits by humans versus the agent;
  - CI runs counted per PR commit (not per branch name, which double-counts);
  - red runs;
  - review rounds;
  - review comments from the bot.
  It flags PRs that needed a human fix. It must exit non-zero when it fails, including when run through the package manager.
- A **weekly workflow** (for example Mondays; monthly suits a repository with only a few PRs a week, as one of the first projects found) that runs the collector and opens a "Retro: week of <date>" issue. No AI model runs there. Use the smallest permissions: contents read, issues write, pull-requests read, actions read.
- A `retro` skill. A human runs it, reading the issue. The skill:
  1. collects the data;
  2. **asks the human which tasks they fixed or steered by hand**, because nothing else records hook lockouts, rejected plans or chat corrections;
  3. finds the **root cause** of each (the missing rule, skill step or test, not just the symptom);
  4. writes `docs/retros/<YYYY>-W<ww>.md` from a template;
  5. makes small fixes (an `AGENTS.md` line, a skill step) in the retro's own PR, and sends behaviour changes and new tests through `write-spec`;
  6. adds each lesson to a **lessons log** table in `docs/retros/README.md`, with date, lesson, where it was encoded, and a link.
- The collector escapes `\` before `|` in table cells, counts `[bot]` authors (Dependabot) as bots rather than humans, and doesn't count cancelled runs as red.
- The retro reads the ledger: a step still "not done" is a finding.
- Lessons that apply to any repository also go back into this prompt.
- **A retro never:**
  - edits a test to make it pass;
  - weakens a guardrail without the human agreeing;
  - edits an approved spec's acceptance criteria.

---

## 2. The workflow, once the harness exists

For each feature, then for each slice (steps 2 to 7 run once per slice, and the agent stops after each slice to ask the human):

1. `write-spec`: a draft. A human approves it.
2. `planner`: a plan. In the early phase, a human approves the plan too.
3. `test-writer`: failing `AC-n:` tests.
4. `implementer`: code until the check command passes.
5. `reviewer`: gets the spec path and base ref only. Fix blocking findings, at most 2 rounds, then ask a human.
6. Verify the result yourself: run the check, and read the diff.
7. When the human asks, `open-pr`: it hands over the PR link and the CI state, and the session ends. CI and the AI reviewer run, and a human merges. A red check is a new session's task.
8. Mark the spec `implemented`, recording any live-procedure results after merge.

**Autonomy ladder.** Each step is earned by the step before it working:
1. **Pair:** the human approves each step while the harness is built.
2. **Plan, then build:** the human approves the plan, and the agent implements it with tests.
3. **Issue to PR:** the agent takes labelled issues and opens PRs.
4. **Scheduled agents:** nightly dependency updates, flaky-test triage and self-healing fixes, each still proposed as a PR.

**Exit gate for the harness phase:**
- an agent opens a PR that passes CI and the review with no human edits;
- every row on the setup ledger is verified, or deliberately off with a reason;
- every spec is `implemented`, with its live procedures recorded.

---

## 3. Harness tests

Keep a dev-only harness package or test folder whose tests check the harness configuration itself, all inside the normal check command:
- agent frontmatter and turn caps;
- skill sections and that the paths they reference exist;
- hook registrations, plus a test that each hook command runs from a bare `/bin/sh` without the user profile;
- deny and allow fixtures for the hooks;
- MCP server settings;
- sandbox and permission settings;
- workflow pins and settings (action versions, `--max-turns`, timeouts, triggers, no `show_full_output`);
- the PR template's sections;
- CODEOWNERS;
- the credential-shape scan;
- the setup ledger's rows name commands that exist, and the live-procedure rows match the spec index;
- every spec has a Slices table within the target and the criteria budget (the slice check);
- dependency rules between modules.

These tests are what stop the harness drifting as agents edit it.

---

## 4. What to produce first

Before writing any harness file, reply with:

1. **Discovery summary:**
   - stack, package manager, language version;
   - existing commands and how long they take;
   - existing CI, tests, agent configuration and branch protection;
   - number of maintainers;
   - whether there is a database or migrations;
   - what touches external services.
2. **A layer-by-layer plan for this repository.** For each layer, 0 to 11, say what you'll build, what you'll adapt or skip and why, and the tools you'll use.
3. **Questions for the human**, each with options and a recommended default. Examples:
   - Which AI reviewer runs in CI, and with which secret?
   - Who are the code owners, and is their review required or only requested?
   - Must commits be signed?
   - Which network hosts may the sandbox reach?
   - Which commands must run outside the sandbox?
   - Is there a migration-review rule?
   - Who runs the weekly retro?
   - Should CI run an AI reviewer at all, and who pays for it? (Default: review in session; CI reviewer opt-in.)
   - Which machines will run agent sessions (cloud, a VM, a laptop), and which OS? The sandbox needs a check on each.
   - Is this repository a template for other projects?
4. **The setup ledger (Layer 0):** the human steps you can already name, each with its command and verify command, and which to do before Layer 1.
5. **The first spec to approve:** usually `fast-feedback`, the one check command.

Then wait for the human's approval before you build anything.
