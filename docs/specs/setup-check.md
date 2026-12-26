---
status: implemented # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
---

# setup-check: verify the human setup ledger against GitHub

## Problem

The human-only steps (branch ruleset, secret scanning, labels, the template flag) were listed under each PR's Risks and then forgotten. Four days after Layer 9, the ruleset on `main` didn't match `docs/github/ruleset-main.json` and secret scanning was off, and only a manual check found it (retro `docs/retros/2026-W50.md`). The maintainer, and any project that copies the template, needs one command that says what is still wrong.

## Scope

**In:**

- `scripts/setup-check.mjs`, behind `pnpm setup:check [--repo owner/name]`. Read-only, Node built-ins only, GitHub through `gh api`, like `scripts/retro-collect.mjs`.
- Checks: the default-branch ruleset against the file, secret scanning and push protection, the template flag, required labels, auto-merge where there is a merge queue, and the pending live procedures in the spec index.
- An `AGENTS.md` Commands line, and a line in `docs/setup.md` pointing at the command.
- The `retro` skill runs it and records failures as findings.

**Out:** (each item says where it goes instead)

- Changing any setting. The script never writes; the human runs the ledger's commands → `docs/setup.md`.
- Machine checks (sandbox, AppArmor, `PATH`) → stay manual rows in `docs/setup.md`; they differ per machine.
- Running it in CI → a later spec, if wanted; it needs a token with administration read.
- `retro-collect` fixes from the same retro → their own spec.

## Behaviour

- Input: `--repo owner/name` (default: the `origin` remote). `gh` must be signed in.
- For each check it prints one line, `ok <name>`, `fail <name>: <what differs>` or `info <name>: <detail>`, then a summary line `setup-check: <n> ok, <n> fail, <n> info`.
- Checks:
  - `ruleset`: an active ruleset targets the default branch, has every rule type in `docs/github/ruleset-main.json` with the same parameters, and has no bypass actors. A UI-made ruleset that differs fails, naming the missing rules and the bypass.
  - `secret-scanning` and `push-protection`: both `enabled`.
  - `template`: `is_template` is `true`.
  - `labels`: `retro` exists.
  - `auto-merge`: `allow_auto_merge` is `true`, if the default branch has a `merge_queue` rule: without it GitHub refuses `pnpm pr:queue`. With no such rule it is `info`, because there is nothing to queue into.
  - `ai-review`: `info` only, with the workflow's state (it is opt-in).
  - `live-procedures`: `info`, one line per spec in the index whose status says `pending`.
- Exit 0 when nothing fails, 1 when a check fails. Any error (no `gh`, not signed in, a 403 or 404) prints one `setup-check:` line on stderr and exits 2.

## Acceptance criteria

- **AC-1:** Given recorded `gh api` responses where every setting matches, when the script runs, then it prints `ok` for ruleset, secret-scanning, push-protection, template and labels, and exits 0. — `packages/harness/test/setup-check.test.ts`
- **AC-2:** Given a ruleset with only `deletion` and `non_fast_forward` and an admin bypass, when the script runs, then the `ruleset` line is `fail` and names `pull_request`, `required_status_checks` and the bypass, and the exit code is 1. — `setup-check.test.ts`
- **AC-3:** Given secret scanning `disabled`, `is_template: false` or no `retro` label, when the script runs, then each is its own `fail` line and the exit code is 1. — `setup-check.test.ts`
- **AC-4:** Given a spec index with two `pending` statuses, when the script runs, then it prints one `info live-procedures` line for each, and they don't change the exit code. — `setup-check.test.ts`
- **AC-5:** Given `gh` fails (not found, or a 403), when the script runs, then stderr has exactly one `setup-check:` line naming the call, stdout is empty, and the exit code is 2. — `setup-check.test.ts`
- **AC-6:** `package.json` has `setup:check`, `AGENTS.md` Commands lists it, `docs/setup.md` names it, and the `retro` skill runs it in its Steps. — `setup-check.test.ts`
- **AC-7 (live procedure):** After merge, the maintainer runs `pnpm setup:check` on `sbush92/ai-bootstrap`. Every `fail` line matches a "not done" or "wrong" row in `docs/setup.md`. After the human fixes those rows, it exits 0. Results recorded below.
- **AC-8:** Given a default branch with a `merge_queue` rule, when the script runs, then `allow_auto_merge: true` prints `ok auto-merge`, and `false` prints a `fail auto-merge` line naming `allow_auto_merge` and exits 1. Given no `merge_queue` rule, then it prints one `info auto-merge` line and the setting doesn't change the exit code. — `setup-check.test.ts`
- **AC-9:** `docs/setup.md` has an Allow auto-merge row under Repository settings, with the command that turns it on and the command that verifies it, and names auto-merge among what `pnpm setup:check` checks. — `setup-check.test.ts`

## Slices

| #   | ACs                          | What ships                                                                             | Est. core lines |
| --- | ---------------------------- | -------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: `pnpm setup:check` and its checks. Came with the template.           | 400             |
| 2   | AC-6, AC-7                   | The command in the docs and the `retro` skill; the live check. Came with the template. | 40              |
| 3   | AC-8, AC-9                   | The `auto-merge` check and its setup row.                                              | 100             |

## Open questions

None open. The three first asked were decided on 2026-12-13 (Decisions).

## Decisions

Product-owner decisions, dated.

- 2026-12-13: approved with every default: `template` is checked, with `--no-template` to skip; no CI run, the `retro` skill runs it in session; no secrets check while the CI reviewer is off.
- 2026-12-26: approved adding the `auto-merge` check and its setup row (AC-8, AC-9), ported from `sam-bush-projects/ai-bootstrap` #105. GitHub had refused `pnpm pr:queue` in chin-up with `Auto merge is not allowed for this repository (HTTP 422)`, although chin-up has a merge queue. The setting is already on here.

## Dependencies

- pr-loop (ruleset file), guardrails (secret scanning), learning-loop (`retro` skill and the `retro-collect` pattern).

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.

- **AC-7, 2026-12-13:** during [PR 22](https://github.com/sbush92/ai-bootstrap/pull/22), `pnpm setup:check --repo sbush92/ai-bootstrap` gave `setup-check: 2 ok, 3 fail, 6 info` and exit 1. The fails were `secret-scanning`, `push-protection` and `template`, which matched the ledger's "not done" rows. The maintainer turned them on, and after merge the same command gave `setup-check: 5 ok, 0 fail, 6 info` and exit 0. Passed.
