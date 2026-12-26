---
spec: docs/specs/refactor-step.md
---

# refactor-step: handoff

## Plan

Sam approved the spec on 2026-12-26. The main session reviewed this plan, as Sam's project rules ask. It is a port, so each slice starts from the template's merged diff (`sam-bush-projects/ai-bootstrap`).

### Slice 1: the `refactorer` agent in the build order (template PRs 93 and 100)

AC-1, AC-2, AC-3. AC-8 is checked live after merge.

1. Tests first: `packages/harness/test/refactor-step.test.ts`; `refactorer` joins the agent list in `agents.test.ts`; `guardrails.test.ts` gets a pattern for the new Limits row.
2. `packages/harness/src/agents.ts`: allow the fifth agent.
3. `.claude/agents/refactorer.md`, the `reviewer.md` description and its `git diff --merge-base <base>`, and the new step in `implement-spec`.
4. `docs/models.md`, `AGENTS.md` (Status shortened to stay under 18,000 bytes), `docs/harness-plan.md`, `packages/harness/AGENTS.md`, `docs/setup.md`, `docs/template-sync.md`.

### Slice 2: `pnpm refactor:check` and the `Refactor:` line (template PR 95)

AC-4 to AC-7.

1. Tests first: `packages/harness/test/refactor-check.test.ts` on temporary git repos, and AC-7 in `refactor-step.test.ts`.
2. `scripts/refactor-check.mjs`, reusing `snapshotTree()` from `.claude/hooks/review-record.mjs`. `--undo` leaves staged work alone and confirms that the hash matches.
3. The `package.json` script; `implement-spec` uses it in place of the temporary copy; the `Refactor:` line in the PR template and `open-pr`.
4. `AGENTS.md`, `packages/harness/AGENTS.md` and the ledger row.

### Risks

- Sandboxed shell commands can't write in `.claude/`, so `--undo` can't restore a file there. It exits 2 and names the file.
- Files that git ignores are not in the snapshot.

## Slices

| #   | State       | Branch                       | PR  |
| --- | ----------- | ---------------------------- | --- |
| 1   | in review   | claude/project-thread-7k3wh3 | #8  |
| 2   | not started |                              |     |

## Next session

Start line: `Build slice 2 of docs/specs/refactor-step.md`, in a new session from latest main, after slice 1 is merged.

Read: the spec, this file, and the template's PR 95 with its files.

Lessons:

- `git diff <base>` also shows changes that only main has, and misses untracked files. Use `git diff --merge-base <base>` plus `git ls-files --others --exclude-standard`.
- `AGENTS.md` is close to its 18,000-byte and 200-line caps: trim it before you add to it.
- With several repos checked out, agents with the same name collide. Name this repo's agent file in the prompt.
