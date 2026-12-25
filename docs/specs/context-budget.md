---
status: implemented # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
---

# context-budget: a size cap on what every session loads, and an earlier handoff

## Problem

Every session and every subagent loads `AGENTS.md` through `CLAUDE.md`. It grew from 4 KB to 32 KB (about 8,000 tokens) in eight days, and 45 of 153 commits changed it. A slice runs the main session and three or four subagents, so it loads about 32,000 tokens of `AGENTS.md` copies before any work, and more when a skill or agent tells the model to `Read` the file it already has. About half of the file is human setup, known gaps and hook internals that most tasks never need. Nothing stops it growing, and nothing tells a session to hand off before its context is crowded. The maintainer, and every project that copies the template, needs a lean start and an early handoff.

## Scope

**In:**

- A size cap on root `AGENTS.md`, as an `AGENTS.md` Limits row, checked in `pnpm check`. It ratchets down slice by slice.
- No skill or agent tells the model to read `AGENTS.md` as a file: it is already in context.
- Detail that only some tasks need moves to path-scoped rules in `.claude/rules/` (loaded only when the session touches matching files) or to `docs/setup.md` (human steps). `AGENTS.md` keeps a one-line pointer per moved section.
- A handoff threshold in `AGENTS.md` Sessions. Small slices, new sessions and the right model per task (`docs/models.md`) keep the context small, not compaction.

**Out:** (each item says where it goes instead)

- Porting to job-alerts and Portfolio → template-sync ports, one thread per repo, after this merges.
- Package `AGENTS.md` files → not loaded at startup (no `CLAUDE.md` imports them); no cap now.
- Which repositories a claude.ai project clones into each thread → a project setting, a human choice.
- Measuring context use in `retro-collect` → not possible from git and PR data (session-per-slice, Out).
- MCP tool definitions → Claude Code defers MCP tools by default (tool search), so `.mcp.json` costs almost nothing at startup.

## Behaviour

- `checkContextBudget()` in `packages/harness/src/context-budget.ts` reads the `AGENTS.md size` row from `AGENTS.md` Limits (bytes) and fails when root `AGENTS.md` is larger: `context-budget: AGENTS.md is <n> bytes, cap <cap> (AGENTS.md Limits)`. A missing row fails with `context-budget: AGENTS.md Limits has no "AGENTS.md size" row`.
- It fails a skill (`.claude/skills/*/SKILL.md`) or agent (`.claude/agents/*.md`) line that tells the model to read `AGENTS.md` as a file (`Read AGENTS.md`, `` Read `AGENTS.md` ``). A pointer to its sections stays allowed: `AGENTS.md (in context): Limits, Boundaries`.
- It fails a `.claude/rules/*.md` file without a non-empty `paths:` list, or with a glob that matches no tracked file.
- Cap values by slice: 33,000 (slice 1, today's size), 27,500 (slice 3), 18,000 (slice 4, about 4,500 tokens).
- `AGENTS.md` also stays under 200 lines, Claude Code's published target for a `CLAUDE.md` file. The AC-6 test checks it; it has no Limits row.
- Sessions adds: end at a handoff when the slice's PR is open, after any compaction, or when the context passes half the window. No setting makes auto-compaction fire early: Claude Code's default compaction is only the last resort.

## Acceptance criteria

- **AC-1:** Given an `AGENTS.md` larger than its `AGENTS.md size` Limits row, when `checkContextBudget()` runs, then it returns `context-budget: AGENTS.md is <n> bytes, cap <cap> (AGENTS.md Limits)`; with no row it returns the missing-row error; on the repo's own `AGENTS.md` it returns no errors. — `packages/harness/test/context-budget.test.ts`
- **AC-2:** Given a skill or agent file with a line `Read AGENTS.md` (or `` Read `AGENTS.md` ``), when `checkContextBudget()` runs, then it returns an error naming the file and line; on the repo's own skills and agents it returns none. — `packages/harness/test/context-budget.test.ts`
- **AC-3:** Given `.claude/rules/`, when `checkContextBudget()` runs, then every rule file has a non-empty `paths:` list whose globs each match a tracked file, a fixture without `paths:` fails, and each `AGENTS.md` section whose detail moved names its rule file. — `packages/harness/test/context-budget.test.ts`
- **AC-4:** Given `AGENTS.md` and `.claude/settings.json`, when the test reads them, then Sessions names the three handoff triggers (PR open, compaction, half the window), settings set neither `env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` nor `autoCompactWindow`, and Limits has no auto-compact row. (Changed 2026-12-23, see Decisions.) — `packages/harness/test/context-budget.test.ts`
- **AC-5 (live procedure):** Given a local session on main after slice 3, when a human runs `/context` at the first prompt, then Memory files show `AGENTS.md` and no `.claude/rules/` file; after asking the session to read `.claude/hooks/merge-guard.mjs`, the session has loaded `.claude/rules/hooks.md` (a cloud thread or container run counts for this half). Record both token counts. (Changed 2026-12-23: `/context` does not list a rule loaded mid-session, see Decisions.) — results recorded below after merge.
- **AC-6:** Given main after slice 4, when `pnpm check` runs, then the `AGENTS.md size` row is at most `18000`, `AGENTS.md` has fewer than 200 lines, and `checkContextBudget()` passes. (Changed 2026-12-23, see Decisions.) — `packages/harness/test/context-budget.test.ts`

## Slices

| #   | ACs        | What ships                                                                                                                                                                                                            | Est. core lines |
| --- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2 | Walking skeleton: `checkContextBudget()` in `pnpm check`, the Limits row at 33,000, and the skill and agent lines that re-read `AGENTS.md` rewritten.                                                                 | 180             |
| 2   | AC-4       | Handoff threshold in Sessions, the Limits row, the settings `env` value and its `checkGuardrails()` case.                                                                                                             | 90              |
| 3   | AC-3, AC-5 | Hooks and Guardrails detail (known gaps, launcher, sandbox side effects) moves to `.claude/rules/hooks.md` and `guardrails.md`; cap to 27,500. Also removes the early auto-compaction (AC-4 as changed 2026-12-23).   | 350             |
| 4   | AC-6       | Pull requests, Connected tools and Learning loop human steps move to `docs/setup.md` or `.claude/rules/pr.md`; Architecture map becomes a short list without what Claude can `ls`; cap to 18,000 and under 200 lines. | 350             |

Slices 3 and 4 are mostly moved lines, which count twice (deletion and addition). They stay separate so each PR moves one area and its tests.

## Open questions

- Existing approved specs pin text in `AGENTS.md` (for example pre-push-review AC-9 and merge-main-before-push AC-4 read "Known gaps" from the Hooks section). Moving that text changes where those tests look. → default: this spec's approval covers re-pointing those tests at the rule file; their criteria keep their numbers and meaning, and each changed test is listed in the slice's PR under Risks.
- Do cloud threads in a claude.ai project load `.claude/rules/`? → default: assume yes (rules are memory, not settings); AC-5 checks it locally, and a cloud thread checks it once with `/context` or by asking for a rule's content. If not, the moved text stays reachable by path from the `AGENTS.md` pointer. → settled 2026-12-23: yes, seen in a cloud thread (results below).
- Cap value. → settled 2026-12-23: 18,000 bytes and under 200 lines (Decisions).

## Decisions

Product-owner decisions, dated.

- 2026-12-17: Approved by the product owner, with every open question at its default: approval covers re-pointing existing tests at the rule files (listed under Risks in each PR); assume cloud threads load `.claude/rules/` and verify once; cap 16,000 bytes; auto-compact at 50%.
- 2026-12-23: No early compaction. The product owner: "I want to avoid compacting in favor of managing context window by keeping small vertical slices and new threads and smart model choices for the right task". This replaces the 50% threshold approved on 2026-12-17 and answers slice 2's open `autoCompactWindow` question. Read as: slice 3 removes both settings and the `Auto-compact threshold` Limits row, and AC-4 changes to match; the three handoff triggers stay.
- 2026-12-23: Final cap. Asked which size to aim for, the product owner said "go with best practice". Read as: Claude Code's docs say to target under 200 lines per `CLAUDE.md` file, so slice 4 aims for under 200 lines and 18,000 bytes (about 200 lines at the density of the file then), not the 16,000 bytes approved on 2026-12-17. The numbers are our reading, not the product owner's words. The 27,500 after slice 3 was only the step in between.
- 2026-12-23: AC-5's second half changed after the live run, proposed by the agent; the product owner accepts it by merging the PR that records it. It expected `/context` to list `.claude/rules/hooks.md` after the read. `/context all` listed only launch files, so the criterion now asks that the session loaded the rule, and a cloud thread and a container run count as evidence for that half.

## Dependencies

- session-per-slice (handoff files, the summarized-context rule).
- slice-sizing (`scripts/core-lines.mjs` Limits reader, reused for the new row).

## Live procedure results

- **AC-5, 2026-12-23 (America/Denver):** startup half passed, inferred from equal totals and confirmed by the container run. The second half failed as first written, because `/context` doesn't list the rule, and passed as changed (Decisions).
  - **Local, the product owner, Claude Code 2.1.357,** commit not recorded; after slice 3, because the session cited `.claude/rules/hooks.md`: `/context` at the first prompt gave Memory files 9.7k tokens (a total, no file list). After the session read `.claude/hooks/merge-guard.mjs`, `/context all` still gave 9.7k and listed only `CLAUDE.md` (4 tokens) and `AGENTS.md` (9.7k). The equal totals mean no rule file was counted at the start. Messages went from 8.7k to 26.4k, which includes the hook file and the replies, so the rule has no token count of its own. This session had no way to show whether the rule loaded.
  - **Cloud thread, on main at `e189609`:** reading `.claude/hooks/merge-guard.mjs` with the Read tool added the full text of `.claude/rules/hooks.md` to the conversation, unasked. So cloud threads load `.claude/rules/` too.
  - **Container copy of `e189609`, Claude Code 2.1.358** (`settings.json` and `.mcp.json` removed, a local mock API that asks for one Read): an `InstructionsLoaded` hook logged `session_start CLAUDE.md`, `include AGENTS.md`, then `path_glob_match .claude/rules/hooks.md`, triggered by `merge-guard.mjs`. The rule's text was not in the first request and was in the messages of the second.
  - To repeat the check, log the `InstructionsLoaded` hook; don't rely on `/context`.
