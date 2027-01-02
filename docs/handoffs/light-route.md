---
spec: docs/specs/light-route.md
---

# light-route: handoff

## Plan

Reviewed 2027-01-02 by the main session, from the merged diffs of template PRs 169 and 174. No `planner` run: the template's plan already covers every file. Tests for AC-1 to AC-6 are unit tests in `packages/harness/test/light-route.test.ts`; AC-7 is live.

### Slice 1 (AC-1 to AC-4), template PR 169

1. Tests first: `light-route.test.ts`, and a `LIMIT_PATTERNS` entry in `guardrails.test.ts` for the new Limits row.
2. `scripts/security-paths.mjs` gets `patternsAt()`, moved from `review-verdicts.mjs`. `scripts/slice-size.mjs` gets `--light`. `checkSpecSlices()` in `packages/harness/src/specs.ts` checks `Route`.
3. `implement-spec` gets the `## Light route` section. `resume` and the handoff template know `No plan yet`.
4. `AGENTS.md`: the Limits row and `[--light]`. The file is exactly at its size limit, so the Limits table loses its padding, as in the template's PR 175. Two Tests bullets become one, to stay under 200 lines.
5. Dated notes in the `subagents`, `refactor-step` and `skills` specs. `pnpm slice:size` exits 1 for four specs, as the spec says.

`scripts/` is a sensitive path, so /security-review runs before the push.

### Slice 2 (AC-5 to AC-7), template PR 174

1. Tests first: AC-5 and AC-6 in `light-route.test.ts`, and `Route` in the Slices header that `vertical-slices.test.ts` pins.
2. The spec template's `Route` column, and `### Light route` under Slice rules in `docs/specs/README.md`.
3. `write-spec` proposes a route, the `reviewer` blocks a light slice that breaks a condition, and `open-pr` and the PR template get the `Route:` line.
4. One sentence in `AGENTS.md` Subagents, a dated note in the `vertical-slices` spec, and an AC-7 row in `docs/setup.md`.

## Slices

| #   | State       | Branch                         | PR  |
| --- | ----------- | ------------------------------ | --- |
| 1   | in review   | `claude/project-thread-lfqolx` |     |
| 2   | not started |                                |     |

## Next session

Start line: `Build slice 2 of docs/specs/light-route.md`, in a new session from latest main.

Now: branch `claude/project-thread-lfqolx`, uncommitted none, last `pnpm check` passed, next action queue the slice 1 PR when every check is green, then build slice 2.

Read: this file, the spec and template PR 174.

Lessons:

- Mark no slice `light` until slice 2 is merged: only then does the `reviewer` check the conditions.
- `approval-rules.test.ts` rejects "human", "approve" and "plan" close together in `implement-spec` and the handoff template.
