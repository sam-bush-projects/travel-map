---
spec: docs/specs/approval-rules.md
---

# approval-rules: handoff

## Plan

Written and reviewed by the main session, 2026-12-26, from the merged diff of template PR 99. No `planner` run: the template's plan already covers every file.

- **Tests first:** `packages/harness/test/approval-rules.test.ts` (AC-1 to AC-4), with changed cases in `pr-queue-docs.test.ts` and `vertical-slices.test.ts`. AC-5 is live, after merge.
- **Rules:** `AGENTS.md` in place, without growing; the `implement-spec`, `open-pr`, `port-template` and `retro` skills; the `planner`, `test-writer` and `implementer` agents; `.claude/rules/pr.md`; the PR template footer; the handoff template; the `merge-guard` message (text only).
- **Notes:** one dated note under Decisions in `agent-queue`, `subagents`, `session-per-slice`, `skills`, `vertical-slices` and `pr-loop`. No criterion changes.
- **Left out:** the bootstrap prompt, `README.md` and the template's own `pr-loop` AC-8 result.
- `pnpm slice:size` exits 1 for seven specs. Sam allowed that.
- `merge-guard.mjs` is a sensitive path, so /security-review runs before the push.

## Slices

| #   | State     | Branch                         | PR  |
| --- | --------- | ------------------------------ | --- |
| 1   | in review | `claude/project-thread-35wf6c` | #16 |

## Next session

No slice is left to build. After the PR merges, AC-5 is recorded by the next approved spec that is built in a cloud thread.

Start line: `Record the AC-5 live check of docs/specs/approval-rules.md`, in a new session from latest main.

Read: AC-5 in the spec and its row in `docs/setup.md`. Then record the result in both, and set the spec to `implemented`.

Lessons: `docs/specs/usage-handoff.md` (not built) has a hook message that says not to commit or push unless the human asked. Check it against these rules before building that spec.
