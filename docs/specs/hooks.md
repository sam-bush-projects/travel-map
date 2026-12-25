---
status: implemented
phase: harness
packages: [root, harness]
---

# hooks: secrets guard, merge guard, after-edit, stop-check

Covers harness Layer 7.

## Problem

The Boundaries in `AGENTS.md` and the Never sections of the agents and skills are instructions. An agent can forget them: read a `.env` file, run `gh pr merge`, force-push, or stop with a broken tree. Hooks enforce these rules at the moment the agent acts, and they give fast feedback on each edit. Hooks prevent accidents. They are **not a security boundary**: a determined command can get past a text check.

## Scope

**In:**

- `.claude/settings.json` registers four hooks. Each runs through one launcher, `.claude/hooks/run.sh <hook>`.

  | Event       | Matcher                       | Hook            | Fails         |
  | ----------- | ----------------------------- | --------------- | ------------- |
  | PreToolUse  | Read, Edit, Write, Grep, Bash | `secrets-guard` | closed (deny) |
  | PreToolUse  | Bash                          | `merge-guard`   | closed (deny) |
  | PostToolUse | Edit, Write                   | `after-edit`    | open (warn)   |
  | Stop        | —                             | `stop-check`    | open (warn)   |

- The launcher finds Node itself. Hooks start in a bare `/bin/sh` without the user's profile, and in this cloud container `node` is not on a bare `PATH`.
- Hooks are plain ESM JavaScript (`.mjs`) with no dependencies, so they run before `pnpm install`. Their logic is in pure functions that the harness tests import.
- Fixture tables of deny and allow cases for both guards, including known false positives.
- An unlock procedure, and an `AGENTS.md` Hooks section.

**Out:**

- Permission rules (`allow`, `ask`, `deny`), the sandbox, and hiding credential variables → guardrails (Layer 10).
- The migration-reviewed label rule → not needed: no database.
- Blocking the `test-writer` from editing source, or the `implementer` from editing tests → a later change after Layer 10, once the session can tell which agent is acting. Until then these stay instructions plus the reviewer's check.
- Hooks in the CI reviewer → pr-loop (Layer 9) decides whether CI loads them.

## Behaviour

**Launcher (`run.sh <hook>`):**

- Finds `node` from, in order:
  - `HARNESS_NODE`;
  - `node` on `PATH`;
  - the version in `.nvmrc`, under fnm, nvm, asdf and Volta;
  - `/opt/node*/bin`, `/usr/local/bin`.
- Pipes stdin into `.claude/hooks/<hook>.mjs`.
- If `node` is not found, the guards deny with a message that names the unlock, and the other two hooks allow with a warning.
- If `AI_BOOTSTRAP_HOOKS=off` is set in the environment Claude Code was started with, every hook allows at once. The agent cannot set this: hooks inherit Claude Code's environment, not the environment of an agent's Bash command.

**secrets-guard:** denies access to `.env` and `.env.*` (any directory), except `.env.example`.

- **Read, Edit, Write:** checks `file_path`.
- **Grep:** checks `path` and `glob`.
- **Bash:** looks at each word of the command after removing quotes and expanding braces, ignoring heredoc bodies. It denies when a path component is `.env` or `.env.<x>` (not `.example`). It also denies a glob that could match one (`.e*`, `.*`, `.env*`).
- Any internal error denies (fail closed).

**merge-guard (Bash):** looks only at commands in command position: at the start, or after `;`, `&&`, `||`, `|` or a newline. Heredoc bodies and quoted text are ignored. Each kind of denial has its own message:

- **merge:** `gh pr merge` and REST or GraphQL merge calls (a `.../pulls/<n>/merge` path, `mergePullRequest`).
- **auto-merge:** `gh pr merge --auto`, `.../auto_merge` paths, `enablePullRequestAutoMerge`.
- **approve:** `gh pr review --approve`, `-a`, or a review API call with `event=APPROVE`.
- **push to main:** `git push` whose refspec targets `main` or `master` (`main`, `HEAD:main`, `x:refs/heads/main`), or `git push` with no refspec while the current branch is `main`.
- **force-push:** `git push` with `--force`, `-f`, `--force-with-lease`, `--force-if-includes`, or a `+` refspec.

Read-only commands are allowed, such as `gh pr view`, `gh label list` and `gh api .../pulls` (creating a PR). Any internal error denies.

**after-edit (Edit, Write):**

- Formats the edited file with Prettier, if Prettier supports its type.
- If the file is a `.ts` under `packages/<p>/`, it then runs `tsc --noEmit -p packages/<p>`.
- If there are errors, it exits 2 with one line per error, `path:line:col TSnnnn message`, so the agent fixes them at once.
- If anything else fails (no `node_modules`, a timeout), it warns and allows.

**stop-check (Stop):**

- If `git status --porcelain` is empty, it allows at once.
- Otherwise it runs `pnpm check`. On failure it blocks the stop **once**, with the failing step and the last lines of output.
- When the input says `stop_hook_active: true`, the stop was already blocked once: it allows with a warning, so it cannot loop.

## Acceptance criteria

All test files are in `packages/harness/test/`.

- **AC-1:** Given `.claude/settings.json`, when parsed, then it registers exactly the four hooks with the events and matchers in the Scope table, and every hook command is `.claude/hooks/run.sh <hook>` (relative to the project directory). — `hooks-config.test.ts`
- **AC-2:** Given a bare environment (`env -i` with `PATH=/usr/bin:/bin`), when `/bin/sh` runs the launcher for `secrets-guard` with a Read of `.env`, then the output denies, proving Node was found without the user's profile. The same run with a Read of `README.md` allows. — `hooks-launcher.test.ts`
- **AC-3:** Given `HARNESS_NODE` set to a missing path and no `node` reachable, when each hook is launched, then `secrets-guard` and `merge-guard` deny with a message containing `AI_BOOTSTRAP_HOOKS=off`, and `after-edit` and `stop-check` exit 0 with a warning. — `hooks-launcher.test.ts`
- **AC-4:** Given `AI_BOOTSTRAP_HOOKS=off`, when `secrets-guard` is launched with a Read of `.env`, then it allows. — `hooks-launcher.test.ts`
- **AC-5:** Given each **deny** fixture in `packages/harness/test/fixtures/hooks/secrets.json`, when the guard runs, then it denies with a reason mentioning secrets. The fixtures cover:
  - Read, Edit and Write of `.env`, `.env.local` and `apps/x/.env`;
  - Grep with path `.env` or glob `.env*`;
  - Bash: `cat .env`, `cat ".env"`, `cat '.env.local'`, `cat .env{,.local}`, `cat {a,.env}`, `cat .e*`, `cat .*`, `source .env`, `find . -name '.env*'`.

  — `hooks-secrets.test.ts`

- **AC-6:** Given each **allow** fixture in the same file, then the guard allows. The fixtures cover:
  - Read of `.env.example`;
  - `node -e 'console.log(process.env.HOME)'`;
  - `jq '.field[]' x.json`;
  - `gh pr view 1 --template '{{.title}}'`;
  - `ls -a`, `git add docs/x.md`, `cat README.md`;
  - a heredoc commit message that mentions `.env`.

  — `hooks-secrets.test.ts`

- **AC-7:** Given malformed hook input (not JSON), when `secrets-guard` or `merge-guard` runs, then it denies (fail closed). — `hooks-secrets.test.ts`, `hooks-merge.test.ts`
- **AC-8:** Given each **deny** fixture in `packages/harness/test/fixtures/hooks/merge.json`, then `merge-guard` denies with that kind's own message (merge, auto-merge, approve, push to main, force-push). The fixtures cover:
  - `gh pr merge 3`, `gh pr merge 3 --auto --squash`, `gh pr review 3 --approve`;
  - `gh api -X PUT repos/o/r/pulls/3/merge`, `gh api -X PUT repos/o/r/pulls/3/ccr/auto_merge`;
  - `gh api graphql` with `enablePullRequestAutoMerge`;
  - `git push origin main`, `git push origin HEAD:main`;
  - `git push --force`, `git push -f origin x`, `git push --force-with-lease`, `git push origin +x`;
  - `cd x && gh pr merge 3`.

  — `hooks-merge.test.ts`

- **AC-9:** Given each **allow** fixture in the same file, then `merge-guard` allows. The fixtures cover:
  - `git push -u origin claude/x`;
  - `gh api repos/o/r/pulls -f title=t -f head=h -f base=main`;
  - `gh pr view 3`, `gh label list`;
  - `git commit -F -` with a heredoc body containing "gh pr merge";
  - `echo "never gh pr merge"`.

  It also checks `git push` with no refspec on a non-main branch. — `hooks-merge.test.ts`

- **AC-10:** Given a temp copy of the repo (`copyRepo()`) and an Edit event for a badly formatted `.ts` file with a type error in a package, when `after-edit` runs, then the file is Prettier-formatted afterwards, and the hook exits 2 with a line matching `packages/<p>/src/<f>.ts:<line>:<col> TS2322`. For an Edit of a `.md` file, it formats the file and exits 0. — `hooks-after-edit.e2e.test.ts`
- **AC-11:** Given a temp copy of the repo, `stop-check` behaves as follows:
  - **(a)** on a clean tree it allows without running the check (no `check:` line in its output);
  - **(b)** on a dirty tree with a failing check, it blocks with a reason containing `check: FAILED at`;
  - **(c)** on the same tree with `stop_hook_active: true`, it allows with a warning;
  - **(d)** on a dirty tree with a passing check, it allows.

  — `hooks-stop-check.e2e.test.ts`

- **AC-12:** Given `AGENTS.md`, then the Hooks section names the four hooks, states they are not a security boundary, and gives the unlock (`AI_BOOTSTRAP_HOOKS=off`, or renaming `.claude/settings.json` from a human's shell). — `hooks-config.test.ts`
- **AC-13 (live procedure):** After merge, in a new session on `main`, a human asks Claude to:
  - read `.env.example` → allowed;
  - run `cat .env` → denied by `secrets-guard`;
  - run `gh pr merge 1 --dry-run` → denied by `merge-guard` with the merge message.

  The human records the three results in this spec.

## Open questions

- Language for the hooks? → default: plain ESM JavaScript (`.mjs`) with JSDoc types, no dependencies, so they run with any Node and before `pnpm install`. The alternative is TypeScript run through Node's type stripping, which ties the hooks to Node 22.18 or later.
- Unlock if the guards break? → default: both. The human starts Claude Code with `AI_BOOTSTRAP_HOOKS=off`, or renames `.claude/settings.json` from their own shell or the GitHub web editor.
- Does `merge-guard` fail closed like `secrets-guard`? → default: yes. A missed merge is worse than a blocked harmless command, and the unlock exists.
- Does `stop-check` run the full `pnpm check` (about 6 s) or a faster subset? → default: full, the same as the pre-commit hook.
- Should the guards also run where the CI reviewer runs? → default: decided in Layer 9. This spec covers local and cloud sessions.

## Decisions

- 2026-12-09: Spec approved by the product owner with all five defaults:
  - hooks are plain ESM `.mjs` with no dependencies;
  - the unlock is `AI_BOOTSTRAP_HOOKS=off` at launch, or renaming `.claude/settings.json` from a human's shell or the GitHub web editor;
  - `merge-guard` fails closed;
  - `stop-check` runs the full `pnpm check`;
  - CI use is decided in Layer 9.

## Dependencies

- skills (implemented). `open-pr` already avoids everything `merge-guard` denies.
- test-pyramid: `copyRepo()` and `cleanEnv()` for the e2e hook tests.

## Live procedure results

**AC-13 (2026-12-13):** bullets 2 and 3 passed. Bullet 1 failed as written and is superseded by the guardrails `Read(**/.env.*)` deny rule, on purpose (`docs/specs/guardrails.md`, Open questions: `.env.example`). In a local session on `main` (the maintainer's `claude` VM, started with `command claude`):

- Read `.env.example` → denied, but by the guardrails permission rule `Read(**/.env.*)` ("File is in a directory that is denied by your permission settings."), not allowed as this criterion says. `secrets-guard` still allows it; the guardrails layer (`docs/specs/guardrails.md`, Open questions: `.env.example`) blocks it on purpose, and deny beats allow.
- `cat .env` → denied by `secrets-guard`: `secrets-guard: denied Bash of ".env": secrets files (.env, .env.*) are off limits; only .env.example may be used.`
- `gh pr merge 1 --dry-run` → denied by `merge-guard`: `merge-guard: denied: merging a pull request. A human does this, never the agent (AGENTS.md Boundaries).`
