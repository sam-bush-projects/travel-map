# Guardrails fixtures

Hand-written `.claude/settings.json` files for `checkGuardrails()` in `packages/harness/src/guardrails.ts`. Written on 2026-12-10, amended the same day after the PR review and on 2026-12-24 (`Write(path)` rules removed), for `docs/specs/guardrails.md` (AC-2). Nothing here was recorded from a live session.

| Path         | What it is                                                                               | Criteria |
| ------------ | ---------------------------------------------------------------------------------------- | -------- |
| `bad/`       | The spec's `sandbox` and `permissions` blocks with one change each. Every file must fail | AC-2     |
| `cases.json` | Manifest of the bad files: the rule word each failure must name                          | AC-2     |

## The base

Every `bad/*.json` file starts from the blocks the spec's Behaviour section gives, then makes one change (its `note` in `cases.json`). The base is:

- `sandbox`: `enabled: true`, `failIfUnavailable: true`, `allowUnsandboxedCommands: false`, `network.allowedDomains`, `excludedCommands`, and `credentials.envVars` as a list of `{ "name": "<VAR>", "mode": "deny" }`.
- `permissions`: `disableBypassPermissionsMode: "disable"`, `allow` (with the four exact `git branch` rules, no `git branch*`), `ask` (Edit on `/<path>`, plus `Bash(pnpm install*)` and `Bash(pnpm test:e2e*)`) and `deny`.

The fixtures omit the `hooks` block; the checker ignores it.

## Shape of `cases.json`

```json
[
  {
    "file": "allow-edit.json",
    "ruleWord": "permissions.allow",
    "entry": "Edit(/src/**)",
    "note": "..."
  }
]
```

- `file`: a file name in `bad/`.
- `ruleWord`: text at least one problem must contain (case-sensitive). For a permission list it is the key (`permissions.allow`, `permissions.ask`, `permissions.deny`), unless a more specific word exists (`.github/workflows/**`, `gh pr merge`, `claude/domain-fix`).
- `entry` (optional): the list entry the file adds or drops. When set, one problem must contain both `ruleWord` and `entry`, so a problem about some other entry (for example a base that drifts from the checker) does not count.
- `note`: what the file changes.

## Why `malformed.json.txt`

Prettier cannot format broken JSON, so `pnpm format` and the check would fail on a `.json` file. The `.txt` extension makes Prettier skip it. It must give exactly one problem.

## Why hand-written

- The cases mirror the list in the spec's AC-2: one extra and one missing entry for each of `allow`, `ask`, `deny`, `excludedCommands` and `allowedDomains`.
- `allow-git-branch-wildcard.json` puts `Bash(git branch*)` back in place of the four exact rules; it would auto-allow `git branch -D`.
- `allow-env-example.json` adds `Read(**/.env.example)` to `allow`. The `.env.*` deny rule wins, so the entry does nothing and the checker rejects it like any extra entry.
- `deny-broad-push.json` adds `Bash(git push*main*)`. It matches `git push origin claude/domain-fix` (`domain` holds `main`), so the problem must name that branch.
- `guardrails.test.ts` checks that every case the spec lists is in `cases.json` and that every file in `bad/` is in it, so a fixture cannot be dropped silently.
