---
paths:
  - ".claude/hooks/**"
  - ".claude/settings.json"
  - "packages/harness/test/hooks-*.ts"
  - "packages/harness/test/fixtures/hooks/**"
---

# Hooks

Detail behind the Hooks section of `AGENTS.md`. Spec: `docs/specs/hooks.md`. Seven hooks, registered in `.claude/settings.json`. They prevent accidents. They are **not a security boundary**: a determined command can get past a text check.

| Hook            | Runs on                                   | Does                                                                                                        | Fails         |
| --------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------- |
| `secrets-guard` | PreToolUse: Read, Edit, Write, Grep, Bash | Denies `.env` and `.env.*` (not `.env.example`), and globs that could match them.                           | closed (deny) |
| `merge-guard`   | PreToolUse: Bash                          | Denies merge, auto-merge, direct queueing, approve, push to `main`/`master`, force-push.                    | closed (deny) |
| `after-edit`    | PostToolUse: Edit, Write                  | Prettier on the file; `tsc` for a `.ts` under `packages/<p>/`, errors as `path:line:col`.                   | open (warn)   |
| `review-gate`   | PreToolUse: Bash                          | Denies `git push` of a branch behind `origin/main`, and of a tree with no passing in-session review record. | closed (deny) |
| `review-record` | SubagentStop: reviewer                    | Records a passing reviewer report for the working tree in `.claude/reviews/`.                               | open (warn)   |
| `stop-check`    | Stop                                      | Dirty tree: runs `pnpm check` and blocks the stop once if it fails.                                         | open (warn)   |
| `usage-watch`   | UserPromptSubmit, PostToolUse             | Near a usage limit, once per session per window: tells the model to hand off.                               | open (silent) |

- Every hook runs through `.claude/hooks/run.sh <hook>`, which finds `node` without the user's profile: `HARNESS_NODE`, `PATH`, the `.nvmrc` version under fnm, nvm, asdf or Volta, then `/opt/node*/bin` and `/usr/local/bin`.
- `HARNESS_NODE=/path/to/node` points the launcher at a node binary. `HARNESS_NODE_DIRS` is **test-only**: it replaces the fallback directories so tests can hide node.
- No node found: the three guards deny, the other four hooks warn and allow.
- The project status line (`statusline.mjs`) is not a hook. It runs through the same launcher, saves `rate_limits` to `.claude/usage.json` for `usage-watch`, and prints nothing when no node is found.
- **Unlock** (a human only, if the guards break): start Claude Code with `AI_BOOTSTRAP_HOOKS=off`, or rename `.claude/settings.json` from a human's own shell or the GitHub web editor. `AI_BOOTSTRAP_REVIEW_GATE=off` turns off `review-gate` alone (human only, same reason). An agent cannot set either variable: hooks inherit Claude Code's environment, not a Bash command's.
- Known false positives: any Bash command that names `.env` outside a heredoc (write commit messages with `git commit -F - <<'EOF'`); `git push` with no refspec outside a git repo.
- Known gaps (merge-guard does not catch):
  - merges and queue calls through `gh api --input -` or `-F query=@file`;
  - commands inside `bash -c "…"` (quoted text is ignored by design);
  - wrapper options with values, such as `sudo -u x gh pr merge 1`;
  - `gh pr review --approve=true`, and lowercase `event=approve` in `gh api`;
  - a `git push` with no refspec only checks whether the current branch is `main`; `git push --all`, or an upstream of `main` under `push.default=upstream`, is not caught.
- Known gaps (review-gate; unlock with `AI_BOOTSTRAP_REVIEW_GATE=off`):
  - `cd` is followed in order, even inside a subshell, so `(cd x && …) && git push` is checked in `x`; `pushd` is not followed;
  - commands inside `bash -c "…"`, and pushes through git aliases or scripts, are not seen;
  - `--git-dir` and `--work-tree` are denied, not resolved;
  - any passing reviewer run counts, whatever spec and base ref it was given;
  - it reads the local `origin/main` ref and never fetches, so a stale ref passes a branch that is behind the real main (`open-pr` fetches just before it merges; GitHub's up-to-date rule is the backstop); a missing `origin/main` denies every push.
- Known gaps (usage-watch): silent in subagents, on API-key sessions, before the first response, and with a personal status line that does not feed `statusline.mjs`.
- Fixtures: `packages/harness/test/fixtures/hooks/`. Add a case there when a guard gets something wrong.
