---
paths:
  - ".claude/settings.json"
  - ".github/workflows/ai-review.yml"
  - ".github/workflows/conflict-autofix.yml"
  - "packages/harness/src/{guardrails,credentials}.ts"
  - "packages/harness/test/{guardrails,credentials}.test.ts"
  - "packages/harness/test/fixtures/guardrails/**"
---

# Guardrails

Detail behind the Guardrails section of `AGENTS.md`, which keeps the worktree and git rules. Spec: `docs/specs/guardrails.md`. Set in `.claude/settings.json`; `checkGuardrails()` in `packages/harness/src/guardrails.ts` checks every value.

Sandbox (`sandbox`):

- `enabled: true`, `failIfUnavailable: true`, `allowUnsandboxedCommands: false`. Fails closed: Claude Code exits at startup if the sandbox can't start. On Linux it needs `bubblewrap` and `socat`. Exceptions, sandbox off: the CI reviewer and the `conflict-autofix` job (see `.claude/rules/pr.md`).
- Shell commands write only in the repo and the temp directory. There is no `allowWrite` entry.
- Network allowlist (`network.allowedDomains`): `registry.npmjs.org`, `github.com`, `api.github.com`, `*.githubusercontent.com`. Any other host prompts the human.
- Excluded commands run outside the sandbox, but still pass the permission rules and the hooks: `git push *`, `git fetch *`, `git pull *`, `pnpm install*`, `docker *`, `pnpm test:e2e*`, `gh *`, `pnpm pr:queue *`.
- A chained command (`a && b`) runs sandboxed unless every part matches an excluded command.
- Hidden from sandboxed commands (`credentials.envVars`, `mode: "deny"`): `GITHUB_TOKEN`, `GH_TOKEN`, `GITHUB_MCP_PAT`, `ANTHROPIC_API_KEY`, `NPM_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`. Excluded commands still see them, so `gh` and `git push` work.
- Cloud threads in a claude.ai project don't apply the repo's `.claude/settings.json`. A single-repository cloud session outside a project does, and needs `bubblewrap` and `socat` in its setup script (human step); without them it fails at startup.

Permission rules (`permissions`):

- `allow`: `pnpm check`, `pnpm format`, `pnpm test`, `pnpm lint`, `pnpm typecheck`, read-only git (`status`, `diff`, `log`, `show`), and exactly `git branch`, `git branch --show-current`, `git branch -a`, `git branch -r`.
- `Edit(path)` rules cover every built-in file-editing tool, Write included; Claude Code never matches a `Write(path)` rule and warns about it at startup.
- `ask`: Edit on `.claude/**`, `.github/workflows/**`, `.mcp.json`, `AGENTS.md`, `CLAUDE.md`, `scripts/**`, `docs/github/**`, `packages/harness/**`; and `pnpm install*`, `pnpm test:e2e*`, `pnpm pr:queue*`.
- `deny`: Read and Edit on `.env` and `.env.*` anywhere; `gh pr merge`, `gh pr review --approve`, force-push, and a push that names `main` or `master` as the target.
- `disableBypassPermissionsMode: "disable"`: `--dangerously-skip-permissions` is refused.
- `.env.example` is blocked too: deny beats allow. A project that needs it narrows the deny rule in settings and in `checkGuardrails()`.

Worktrees and git (the rules are in `AGENTS.md`; these are the reasons):

- `.claude/worktrees/` is ignored by git, Prettier and ESLint.
- In a stale checkout, `node_modules` no longer matches `package.json`, and pnpm does not reinstall by itself (`verifyDepsBeforeRun: false`). The check runs with the old tools and can pass where CI fails: run `pnpm install`.
- `git push -u` and a tracking branch both write `.git/config`, which is read-only to sandboxed commands.
- The sandbox hides an untracked `.env.*` file in the repo, so Prettier's format step can't read it and the pre-commit hook fails.

Credential scan:

- `credentials.test.ts` runs `scanCredentials()` over every tracked file. `checkMcpConfig()` uses the same `TOKEN_SHAPES`.
- A test fixture that needs a fake token puts `credential-scan: allow` on that line.

Secret scanning (maintainer only, once; agents only give the command):

```sh
gh api -X PATCH "repos/{owner}/{repo}" -f "security_and_analysis[secret_scanning][status]=enabled" -f "security_and_analysis[secret_scanning_push_protection][status]=enabled"
```

Known gaps:

- `gh pr review -a` (the short approve flag) is not denied. Nor are merge and approve with a flag before the subcommand (`gh -R o/r pr merge 1`, `gh pr -R o/r merge 1`). `merge-guard` catches these.
- Pushes to `main` written as `refs/heads/main`, or with options after the refspec, are not denied. `merge-guard` still catches the forms it knows.
- A bare `git push` may not match `git push *`, so it may run sandboxed. Use `git push origin <branch>`.
- Excluded commands run repo or dependency code without the sandbox, with tokens visible and no network fence: `pnpm install` (lifecycle scripts), `pnpm test:e2e` (any `*.e2e.test.ts`), `gh`, `git push`/`fetch`/`pull`, `docker`, `pnpm pr:queue` (`scripts/pr-queue.mjs`).
- On the cloud route, `pnpm pr:queue` misses a push between its last read and the queue call.
- `ask` covers the file-editing tools only. A Bash write (`sed -i AGENTS.md`) is not prompted; the sandbox still limits it to the repo.
- The CI reviewer runs with the sandbox off, so nothing fences its writes: its allowed `git diff`/`log`/`show` accept `--output=<path>`, and its Read tool can read `/proc/self/environ` (the tokens). Only same-repository PRs run it; PR text can still carry prompt injection. Same for `conflict-autofix`, whose token can also write.
- The credential scan ignores a token right after a letter, digit, `+`, `/`, `_` or `-`, so base64 hashes in `pnpm-lock.yaml` don't match. A token in a URL path (`https://ghp_…@github.com`) is missed; GitHub push protection (AC-10) is the backstop.
