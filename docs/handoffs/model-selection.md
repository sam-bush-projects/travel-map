---
spec: docs/specs/model-selection.md
---

# model-selection: handoff

## Plan

Approved 2026-12-23 by Sam (slice 1 only).

- Tests: `packages/harness/test/models.test.ts` (new, AC-1 to AC-4). AC-5 is a live procedure after merge. Two old assertions change, as the spec says: `agents.test.ts` AC-1 (`inherit`) and `pr-loop.test.ts` AC-4 (no `--model`) now require an alias.
  - AC-1 checks that the required rows are included, never that the list is exact: slice 3 adds a row.
  - AC-2 and AC-3 build temp roots and compare the exact, full error list.
- `packages/harness/src/agents.ts`: `readAgent()` also returns `effort`.
- `packages/harness/src/models.ts` (new): `checkModels(root)`. Reuses `tableUnder()` and `readAgent()`. Finds workflows by parsing the YAML for a step that uses `anthropics/claude-code-action@`. An invalid table value is reported alone, with no comparison for that field. A missing `docs/models.md` reads as empty text.
- `docs/models.md` (new): `Checked:`, then `## Agents`, `## Sessions` and `## Rules` (separate `##` sections, because `tableUnder()` reads a whole section). No `Explore` row before slice 3.
- `model` and `effort` in the four agent files; `--model` and `--effort` in `ai-review.yml` (opus, high) and `conflict-autofix.yml` (sonnet, medium, with its own row, because #69 merged first).
- `AGENTS.md` Subagents: one new line for `docs/models.md`, three lines shortened to pay for it. The cap is not raised.
- Docs: a dated note in `subagents.md` and `pr-loop.md`, and `packages/harness/AGENTS.md`.

Sam's answers:

- The slice touches three specs, because AC-4 needs notes in two others, so `pnpm slice:size` exits 1. Accepted once; list it under the PR's Risks. The line cap still applies.
- The blog source in the spec's planner and reviewer table is replaced by the official model-config page. The label stays `practice, judgment`.
- Errors use bare names for agents (`reviewer.md: …`) and full paths for workflows.
- No note in `conflict-autofix.md`.

## Slices

| #   | State       | Branch                       | PR  |
| --- | ----------- | ---------------------------- | --- |
| 1   | in review   | claude/project-thread-00nqm7 |     |
| 2   | not started |                              |     |
| 3   | not started |                              |     |

## Next session

Start line: `Build slice 2 of docs/specs/model-selection.md`, in a new session from latest main. Run the `planner` for slice 2 first.

Read: the spec, this file, `docs/models.md`, `packages/harness/src/models.ts`.

Lessons:

- `docs/models.md` already holds the escalation rule. Slice 2 adds it to `implement-spec`, and the `Models:` line and the 90-day check to the PR template, `open-pr` and `retro`.
- `claude-code-action@v1` passes `--effort` to the CLI unchanged (`base-action/src/parse-sdk-options.ts`).
- Slice 3 needs about 150 bytes in `AGENTS.md`, and almost none are left. It must shorten more text, or wait for the next context-budget slice.
