---
status: approved # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
evidence-date: 2026-12-23
---

# model-selection: one table that says which model runs each agent and session

## Problem

The template does not choose models. All four agents say `model: inherit`, so they run on whatever model the main session has, which is Opus by default on Pro, Max and Team plans. job-alerts and Portfolio already pin planner and reviewer to `opus`, and test-writer and implementer to `sonnet`, so a project started from the template behaves differently from both. The CI reviewer names no model either, and there the default is different: a token from `claude setup-token` runs **Sonnet 5.6**, not Opus ([model configuration](https://code.claude.com/docs/en/model-config)). Nothing records why a model was chosen or when that was last checked.

## Scope

**In:**

- `docs/models.md`: the only place models are chosen. One table for agents and CI jobs (checked), one for sessions a human starts (advice), and the date it was last checked.
- `model` and `effort` in the four agent files, and `--model` and `--effort` in `ai-review.yml`, set from that table.
- `checkModels()` in `pnpm check`: fails when a file and the table disagree.
- One escalation rule: the run that fixes a review's blocking findings uses Opus.
- The PR body says which model ran each agent, so a retro can judge the choice.
- A Haiku `Explore` agent for codebase lookups by the main session.

**Out:** (each item says where it goes instead)

- A `model` key in `.claude/settings.json` → not set. See Open questions.
- Forcing a session's model → not possible from the repo for a claude.ai project thread. The human sets it in **Project settings > General > Threads**, or asks for a model in the task.
- Fable as a default for any role → not planned. It costs twice as much as Opus 5.6 and can bill to usage credits. A human can still pick it for one session.
- `opusplan` and the advisor tool → not used. `opusplan` works only in plan mode, which the harness does not use, and the advisor is deprecated and turns off for subscriptions on 2027-01-05 ([advisor](https://code.claude.com/docs/en/advisor)).
- A model for the `conflict-autofix` job → whichever merges second adds it: if that workflow is on main before slice 1, slice 1 adds its row (`sonnet`, `medium`) and flags; otherwise `checkModels()` fails that spec's build until it does.
- job-alerts and Portfolio → `template-sync`, one thread per repo.

## Behaviour

### `docs/models.md`

Starts with `Checked: YYYY-MM-DD`. Models are aliases (`opus`, `sonnet`, `haiku`), never full IDs, so the table does not age with each release.

**Agents** (checked against the files; slice 3 adds the `Explore` row with its file):

| Runs                              | Model  | Effort | Why                                                                                                       |
| --------------------------------- | ------ | ------ | --------------------------------------------------------------------------------------------------------- |
| `planner`                         | opus   | medium | Turns a spec into decisions every later step follows. A wrong plan costs the whole slice.                 |
| `test-writer`                     | sonnet | medium | Well-scoped: the criteria and the AC → test map are given, and the tests must fail first.                 |
| `implementer`                     | sonnet | medium | Well-scoped: an approved plan, failing tests and `pnpm check` say when it is done.                        |
| `reviewer`                        | opus   | high   | Last check before a push. It must find what the author missed.                                            |
| `Explore`                         | haiku  | medium | Finds files and reports where things are. It decides nothing.                                             |
| `.github/workflows/ai-review.yml` | opus   | high   | The same job as `reviewer`. Must be explicit: the default for a `claude setup-token` token is Sonnet 5.6. |

**Sessions** (advice; the human picks the model when starting one):

| Session                                                                         | Model  | Why                                                                        |
| ------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------- |
| Write or amend a spec, run a retro                                              | opus   | Open-ended judgment, little to check it against.                           |
| Build a slice (`implement-spec`)                                                | opus   | Runs the agents, checks their reports, reads the diff. The bulk is Sonnet. |
| Fix one red CI check, port a merged slice, record a live result, small docs fix | sonnet | Small and well-scoped, with a check or a merged PR to compare with.        |
| A bug nobody has explained yet                                                  | opus   | The cause is unknown, so the task is not well-scoped.                      |

### Rules

- The main session passes no `model` or `effort` when it starts an agent, because either would override the agent file. One exception: when a `reviewer` round has blocking findings, the `implementer` or `test-writer` run that fixes them gets `model: opus`. The limit of 2 review rounds does not change.
- The PR body's Commands run section has one line: `Models: planner opus, test-writer sonnet, implementer sonnet, reviewer opus; escalated: no`. An agent that did not run is left out.
- The retro reads that line on flagged PRs. It re-checks `docs/models.md` when `Checked:` is more than 90 days old or a new model generation is out.

### `Explore`

`.claude/agents/Explore.md` replaces Claude Code's built-in agent of the same name, which otherwise runs on the main session's model (on Opus in a Fable session). Like the built-in, it skips `AGENTS.md`: its frontmatter sets `omitClaudeMd: true`. It is read-only (Read, Grep, Glob), has `maxTurns: 20` with a Limits row, and reports paths with line numbers. It is not a step in the build order.

### Checker

`checkModels(root)` in `packages/harness/src/models.ts` runs in `pnpm check`. It compares each Agents row with the agent's `model` and `effort`, or with `--model` and `--effort` in the workflow's `claude_args`. Errors:

- `docs/models.md: no Checked: YYYY-MM-DD line`
- `docs/models.md: <runs>: model "<value>" is not opus, sonnet or haiku`
- `docs/models.md: <runs>: effort "<value>" is not low, medium, high, xhigh or max`
- `<file>: model "<found>" differs from docs/models.md ("<expected>")`, and the same for `effort`
- `<file>: no row in docs/models.md`, for an agent, or a workflow that uses `anthropics/claude-code-action`
- `docs/models.md: <runs>: file not found`

An absent value is shown as `none`: `reviewer.md: effort "none" differs from docs/models.md ("high")`.

### Earlier decisions this changes

- `subagents` (2026-12-09): "every agent uses `model: inherit`". Replaced by the Agents table.
- `pr-loop` (2026-12-10): "no `--model` flag", so that the template pins no ID that ages. An alias keeps that intent, so the flag is added.
- `subagents` AC-1: "exactly" four agents exist. Slice 3 makes it the four build agents plus `Explore`: it adds a dated note to that spec, an `Explore` entry to `AGENT_RULES`, the change to the AC-1 test, and capital letters to the Limits row pattern in `limitsMaxTurns()`. Its new Limits row also needs a pattern in `LIMIT_PATTERNS` (`guardrails.test.ts`, guardrails AC-6).

Slice 1 adds a dated note to both specs and changes the two test assertions that hold the old decisions (`agents.test.ts` AC-1, `pr-loop.test.ts` AC-4).

## Acceptance criteria

- **AC-1:** Given the repo, when `checkModels()` runs, then it returns no errors, and `docs/models.md` has the `Checked:` line and both tables, with a row for each of the four build agents and `ai-review.yml`. — `packages/harness/test/models.test.ts`
- **AC-2:** Given a temp copy where `implementer.md` says `model: opus`, `reviewer.md` has no `effort`, one table row says `claude-opus-5-6`, one says effort `hihg`, one row names a missing file, an extra agent file has no row and the `Checked:` line is gone, when `checkModels()` runs, then it returns the matching error from Behaviour for each, naming the file or row. — same file
- **AC-3:** Given a temp workflow that uses `anthropics/claude-code-action` with no `--model`, with a `--model` or `--effort` that differs from its row, or with no row in the table, when `checkModels()` runs, then it returns an error naming the workflow; with a matching row, `--model` and `--effort` it returns none. — same file
- **AC-4:** Given `AGENTS.md`, `subagents.md` and `pr-loop.md`, then the Subagents section links `docs/models.md`, and both specs have a dated note naming `model-selection`. — same file
- **AC-5 (live procedure):** Given slice 1 is merged, when a human runs one slice with `/implement-spec` in a local session on Opus and opens `/tasks` while `implementer` runs, then its row shows Sonnet; while `reviewer` runs, it shows Opus. — results recorded below after merge.
- **AC-6:** Given `implement-spec`, then its Steps say to pass no `model` to an agent, except `opus` for the `implementer` or `test-writer` run that fixes blocking findings. — `models.test.ts`
- **AC-7:** Given the PR template and `open-pr`, then both have the `Models:` line under Commands run; given `retro`, then its Steps read that line on flagged PRs and re-check `docs/models.md` after 90 days or on a new model generation. — same file
- **AC-8:** Given `.claude/agents/Explore.md`, when `checkAgents()` and `checkModels()` run, then both pass: it has `model: haiku`, `omitClaudeMd: true`, only Read, Grep and Glob, the five required sections and a `maxTurns` equal to its Limits row; a copy with `Edit` or `Bash` fails. — `packages/harness/test/agents.test.ts`

## Slices

| #   | ACs                          | What ships                                                                                                           | Est. core lines |
| --- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: `docs/models.md`, the agents and the CI reviewer set from it, and `checkModels()` in `pnpm check`. | 330             |
| 2   | AC-6, AC-7                   | Escalation to Opus after blocking findings, and the `Models:` line that lets a retro judge the choice.               | 90              |
| 3   | AC-8                         | The Haiku `Explore` agent for lookups.                                                                               | 100             |

Slice 1 changes more than 4 files outside tests and docs (four agent files, one workflow, `models.ts`). It stays whole because each agent file changes by two lines, and the check fails if any of them is left out.

## Open questions

The options tables follow the approved `evidence-based-recommendations` spec (PR #63).

What this repo's own data can and cannot say: job-alerts, which pins Sonnet for tests and code, merged 39 PRs from 2026-12-08 to 2026-12-20 with 0 CI failures and 3 with a blocking review. That is no sign of a problem with Sonnet, but not proof that it is as good as Opus: no PR records which model ran, there is no comparable Opus-only set, and those PRs were built before Sonnet 5.6 came out on 2026-12-21.

- **Model for `test-writer` and `implementer`.** → default: A.

  | Option                        | Basis          | Evidence                                                                                                                                                                                                                                     | Source                                                                                                                                     |
  | ----------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
  | **A. `sonnet` (recommended)** | practice, data | Anthropic suggests Sonnet for well-scoped coding and Opus for complex agentic coding. Sonnet costs half as much per token ($2/$10 against $4/$20 per million). job-alerts: 39 PRs, 0 CI failures, 3 blocking reviews, with the limits above. | https://platform.claude.com/docs/en/about-claude/models/choosing-a-model, `gh api repos/sam-bush-projects/job-alerts/issues/46` (and `58`) |
  | B. `opus`                     | practice       | Stronger: 57.6% against 52.1% on FrontierCode 2.0, and 73.0% against 67.9% on Terminal-Bench 4.1. Claude Code's docs say to start with Opus for most coding. Twice the token price on the steps that write the most.                         | https://www.anthropic.com/claude/opus, https://www.anthropic.com/claude/sonnet, https://code.claude.com/docs/en/costs                      |
  | C. `inherit` (today)          | judgment       | Cost and quality depend on how the session was started, and nobody sees which model ran.                                                                                                                                                     |                                                                                                                                            |

- **Model for `planner` and `reviewer`.** → default: A.

  | Option                                          | Basis              | Evidence                                                                                                                                                                                                                                                           | Source                                                                   |
  | ----------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
  | **A. `opus`, reviewer at `high` (recommended)** | practice, judgment | The docs say `high` effort is for "work where verification matters", and that Opus is "the recommended starting point for most coding and other complex, multi-step work". That planning and review are such tasks is judgment: the docs give no model for either. | https://code.claude.com/docs/en/model-config                             |
  | B. `sonnet` for `reviewer`                      | practice           | Claude Code's own example `code-reviewer` agent uses Sonnet. Cheaper, but then the same model writes and judges the code, and a missed bug reaches the human.                                                                                                      | https://code.claude.com/docs/en/sub-agents                               |
  | C. Fable                                        | practice           | Anthropic suggests it when Opus at `xhigh` or `max` still falls short. Nothing here shows that.                                                                                                                                                                    | https://platform.claude.com/docs/en/about-claude/models/choosing-a-model |

- **Pin the main session's model in `.claude/settings.json`?** → default: A.

  | Option                                       | Basis    | Evidence                                                                                                                                                                                                              | Source                                       |
  | -------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
  | **A. No; advise in the table (recommended)** | practice | Opus 5.6 is already the default on Pro, Max, Team and the API. A project setting would reapply Opus in every new session, including the small ones the table gives to Sonnet.                                         | https://code.claude.com/docs/en/model-config |
  | B. `"model": "opus"`                         | judgment | The same start for everyone who copies the template, including on Microsoft Foundry, where the default is Sonnet. Claude project threads take their model from Project settings, so it would probably not reach them. |                                              |

- **Add the Haiku `Explore` agent (slice 3)?** → default: A.

  | Option                         | Basis    | Evidence                                                                                                                                                                                                         | Source                                                                                               |
  | ------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
  | **A. Yes, last (recommended)** | practice | Claude Code's docs suggest this exact override for cheaper exploration. Haiku 5.5 costs $0.10/$0.50 per million tokens for prompts up to 100K, 1/40 of Opus. How often sessions use `Explore` here is not known. | https://code.claude.com/docs/en/sub-agents, https://platform.claude.com/docs/en/about-claude/pricing |
  | B. No                          | judgment | One agent fewer to maintain, and no risk that a weak lookup misleads a spec. Lookups keep running on the session's model.                                                                                        |                                                                                                      |

## Decisions

Product-owner decisions, dated.

- 2026-12-23: Sam approved the spec as drafted (decision card in the project thread), with every open question at its default:
  - `test-writer` and `implementer` run on `sonnet`;
  - `planner` and `reviewer` run on `opus`, the reviewer at `high` effort;
  - `.claude/settings.json` sets no main-session model;
  - the Haiku `Explore` agent is built, as the last slice.

  This replaces "every agent uses `model: inherit`" (`subagents`, 2026-12-09) and "no `--model` flag" (`pr-loop`, 2026-12-10).

## Dependencies

- `context-budget` slice 1 (PR #61, merged) caps `AGENTS.md` at 33,000 bytes, and 164 were left on 2026-12-23. Later context-budget slices free space and lower the cap; a slice here that doesn't fit shortens a line it touches and never raises the cap. The edits are small: slice 1 adds one line to Subagents, saying that `docs/models.md` sets each agent's model and the escalation rule (so slice 2 adds nothing); slice 3 adds one Limits row and names `Explore` in Subagents as outside the build order. No Architecture map row.
- `evidence-based-recommendations` (PR #63, merged) defines the options tables. Not needed to build this.

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.
