# Harness plan

How this template's harness is built: one layer per PR, each with its own spec. The brief is `docs/harness-bootstrap-prompt.md`.

## Layers

| #   | Layer                 | Spec               | What it builds here                                                          | Adapted or skipped                                                                                    |
| --- | --------------------- | ------------------ | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 1–2 | Project memory, specs | harness-foundation | `AGENTS.md`, `CLAUDE.md`, `docs/specs/`                                      | —                                                                                                     |
| 3   | Fast feedback         | fast-feedback      | `pnpm check`, pre-commit hook, CI `check` job, `packages/harness`            | —                                                                                                     |
| 4   | Test pyramid          | test-pyramid       | `docs/testing.md`, network guard, shared `cleanEnv()`                        | Integration, e2e, fixtures and docker compose are documented as tiers for projects to add, not built. |
| 5   | Subagents             | subagents          | The five build agents (`refactor-step` adds one) + frontmatter test          | —                                                                                                     |
| 6   | Skills                | skills             | `write-spec`, `implement-spec`, `add-package`, `open-pr` + skill test        | No `add-migration` (no database). `retro` moves to Layer 11.                                          |
| 7   | Hooks                 | hooks              | Launcher, secrets guard, merge guard, after-edit, stop-check + fixture suite | No migration-label rule (no database).                                                                |
| 8   | Connected tools       | mcp                | `.mcp.json` with read-only GitHub server + parse test                        | Database, browser and Sentry deferred.                                                                |
| 9   | PR loop               | pr-loop            | PR template, AI reviewer workflow, CODEOWNERS, ruleset instructions          | The ruleset is set by a human.                                                                        |
| 10  | Guardrails            | guardrails         | Sandbox and permission settings, credential scan, worktree rules             | No migration review.                                                                                  |
| 11  | Learning loop         | learning-loop      | `retro` skill, `retro:collect`, weekly issue workflow, `docs/retros/`        | —                                                                                                     |

## Decisions

Product-owner decisions that apply across layers. Spec-level decisions live in each spec.

| Date       | Decision                                                                                                                                  |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-09 | The repo is a reusable harness template.                                                                                                  |
| 2026-12-09 | Stack: TypeScript, Node 22, pnpm workspaces. Node version superseded 2026-12-26.                                                          |
| 2026-12-09 | AI reviewer: `anthropics/claude-code-action` with an `ANTHROPIC_API_KEY` secret. Superseded 2026-12-11.                                   |
| 2026-12-11 | Reviews run in session. The CI reviewer is an opt-in example (`ai-review` label) on a subscription token (`CLAUDE_CODE_OAUTH_TOKEN`).     |
| 2026-12-09 | CODEOWNERS `* @sbush92`; review requested, not required (single maintainer).                                                              |
| 2026-12-09 | Signed commits not required yet; revisit after testing signing on one PR.                                                                 |
| 2026-12-09 | Sandbox network allowlist: npm registry, `github.com`, `api.github.com`, `*.githubusercontent.com`.                                       |
| 2026-12-09 | Outside the sandbox: `git push`/`fetch`/`pull`, `pnpm install`, `docker`.                                                                 |
| 2026-12-09 | No migration-review rule (no database).                                                                                                   |
| 2026-12-09 | Weekly retro on Mondays, run by the maintainer from the auto-opened issue.                                                                |
| 2026-12-09 | Branch ruleset on `main` is set by the maintainer by hand after Layer 9; agents provide exact steps.                                      |
| 2026-12-13 | The bootstrap prompt is a maintained document: each retro updates it with lessons that apply to any repo. Git history keeps the original. |
| 2026-12-13 | Human setup lives in one ledger, `docs/setup.md`, with a verify command per step. A `setup-check` script is proposed to verify it.        |
| 2026-12-25 | `travel-map` copied from `sam-bush-projects/ai-bootstrap` (template PR 91). Public repo in `sam-bush-projects`; TypeScript, Node, pnpm.   |
| 2026-12-25 | Agent sessions run in claude.ai project threads and on the `claude` VM.                                                                   |
| 2026-12-26 | Node 26 (active LTS) replaces Node 22, to match the template and the other projects.                                                      |

## Repository facts

- Public repository: the AI reviewer must skip fork PRs.
- SHA-256 object format: `actions/checkout` v7+, `gh pr update-branch` may fail.
- One maintainer.
