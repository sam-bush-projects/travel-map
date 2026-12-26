---
status: implemented # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
evidence-date: 2026-12-17
---

# evidence-based-recommendations: label every recommendation with its basis and source

## Problem

Agents and skills ask the human to pick between options, each with "your recommended default", but nothing asks them to say what the recommendation rests on. The maintainer cannot tell a choice backed by this repo's own numbers or an official guide from one that is the model's judgment, or from an "industry trend" remembered from training data that may be out of date. Nothing checks it, so it drifts.

Evaluation of the current agents, skills and specs (2026-12-17, `origin/main` at `b6c65cd`):

| Where                                                                                                        | What it asks for today                                             | Basis required? | Finding                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.claude/skills/write-spec/SKILL.md` step 11                                                                 | "each open question with its options and your recommended default" | No              | The main place choices reach the human. No evidence, no source, no label.                                                                                                  |
| `.claude/skills/implement-spec/SKILL.md` step 3                                                              | the plan's questions, "its options and your recommended default"   | No              | Same gap at plan approval.                                                                                                                                                 |
| `.claude/agents/planner.md` report                                                                           | "Risks and questions for the human" as a bullet list               | No              | Options and a recommendation are not even required, only questions.                                                                                                        |
| `.claude/agents/reviewer.md` report                                                                          | each finding as `file:line`, problem and why                       | Partly          | Good: findings point at the diff. Not required: the rule or source that makes it a finding (an `AGENTS.md` line, a spec criterion, a doc).                                 |
| `.claude/skills/retro/SKILL.md` step 3                                                                       | root cause confirmed from the PR's diff, commits and CI logs       | Yes             | Good: data-driven. Gap: a lesson names no measure, so the next retro cannot tell whether the fix worked.                                                                   |
| `.claude/agents/test-writer.md`, `implementer.md`, `.claude/skills/add-package/SKILL.md`, `open-pr/SKILL.md` | follow the plan and the spec; no choices for the human             | n/a             | No change needed: they carry out decisions, they don't recommend them.                                                                                                     |
| `docs/specs/_template.md` Open questions                                                                     | "Each has a default answer that applies if nobody answers."        | No              | Defaults are one line of prose. Across the 22 specs there are 108 `default:` answers in 21 specs; 12 specs contain any link at all (`grep -c "default:" docs/specs/*.md`). |
| `.claude/`, `AGENTS.md`, spec README, template                                                               | any rule on evidence, sources, best practice or trends             | No              | `grep -rniE "evidence\|best practice\|industry\|trend"` over them finds 0 lines.                                                                                           |

An example of the gap: `docs/specs/context-budget.md` says "12,000 is possible but would cut rules the agents use every task". That may be right, but it is judgment written as a fact, with no measurement of which rules or how often.

## Scope

**In:**

- `docs/evidence.md`: the evidence rules. Four basis labels, what counts as a source for each, the options table, and the freshness rule for trends.
- The spec template's Open questions use the options table; the frontmatter gets `evidence-date`.
- `checkSpecEvidence()` in `pnpm check`: fails a new spec whose open questions lack the table, a basis label, a source or a fresh trend date. Existing specs are exempt by name.
- `write-spec`, `implement-spec`, `planner` and `reviewer` present every recommendation in the options table, and say plainly when a recommendation rests on judgment only.
- `retro`: each lesson names the `retro:collect` measure it should move, and the next retro reports it.
- `AGENTS.md`: one Conventions line pointing at `docs/evidence.md`, and a `Trend source max age` Limits row.

**Out:**

- Rewriting the open questions of existing specs → not planned. They are decided; they stay in the exempt list until they are next changed.
- Checking that a cited URL loads or says what the row claims → the reviewer reads it; no network access in `pnpm check` (`docs/testing.md`).
- Porting to job-alerts and Portfolio → one port per repo through `template-sync`, each in its own thread.
- Recommendations in chat outside a spec, plan or review → covered by the skill text only; nothing can check chat.

## Behaviour

### Basis labels (`docs/evidence.md`)

Every option a human is asked to choose between carries one or more of these labels:

| Label      | Means                                                                   | A valid source                                                                                                              |
| ---------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `data`     | Measured in this repo or its GitHub history.                            | A command in backticks that reproduces it (`wc -c AGENTS.md`, `pnpm retro:collect --since …`), or a repo path with a line.  |
| `practice` | Recommended by an official guide or named standard for the tool in use. | An `https://` link to the vendor's docs or the standard. Blog posts and forum answers are not `practice`.                   |
| `trend`    | Where the industry is moving, from a dated survey, radar or report.     | An `https://` link and the source's date (`YYYY-MM`), no older than `Trend source max age` (Limits) before `evidence-date`. |
| `judgment` | The agent's reasoning, with no data, guide or survey behind it.         | None needed. The Evidence cell gives the reasoning. A recommendation that is `judgment` only is said to be so to the human. |

`evidence-date` in the spec's frontmatter is the date the sources were read. The checker compares trend dates with it, not with today, so the check gives the same answer on any day.

### Options table

Each open question in a spec is a bullet, followed by a table:

```markdown
- **Cap value for `AGENTS.md`.** → default: A.

  | Option                      | Basis    | Evidence                           | Source            |
  | --------------------------- | -------- | ---------------------------------- | ----------------- |
  | **A. 16,000 (recommended)** | data     | `AGENTS.md` is 32,472 bytes today. | `wc -c AGENTS.md` |
  | B. 12,000                   | judgment | Cuts rules agents read every task. |                   |
```

- Exactly one row is marked `(recommended)`, and it is the bullet's default.
- `write-spec`, `implement-spec` and `planner` show the human the same table. `reviewer` gives each Blocking and Should fix finding a `Basis:` line naming the rule, criterion or source.
- When the recommended option's only label is `judgment`, the skill says so in the ask: `No data, guide or survey behind this; it is judgment.`

### Checker

`checkSpecEvidence(specsDir, agentsMd)` in `packages/harness/src/specs.ts` runs in `pnpm check` on every spec not in `LEGACY_NO_EVIDENCE`. Each error starts with the spec slug:

- `<slug>: frontmatter has no evidence-date`
- `<slug>: open question <n> has no options table`
- `<slug>: open question <n> needs exactly one (recommended) row, found <k>`
- `<slug>: open question <n> row "<option>" has unknown basis "<label>"`
- `<slug>: open question <n> row "<option>" (<label>) has no source`
- `<slug>: open question <n> row "<option>" trend source dated <YYYY-MM> is older than <m> months before evidence-date`

A `data` source needs a backtick span; a `practice` or `trend` source needs an `https://` link; a `trend` source also needs a `YYYY-MM` date. A spec with no open questions passes.

## Acceptance criteria

- **AC-1:** Given a fixture spec with an open question and no options table, when `checkSpecEvidence()` runs, then it returns `<slug>: open question 1 has no options table`; given the same spec with a valid table, it returns no errors; on the repo's own specs it returns no errors. — `packages/harness/test/evidence.test.ts`
- **AC-2:** Given fixture specs with zero and with two `(recommended)` rows, an unknown basis `opinion`, a `practice` row with no link, a `data` row with no backtick span, and no `evidence-date`, when the checker runs, then it returns each error from Behaviour, naming the question number and row. — same file
- **AC-3:** Given a `trend` row dated 13 months before `evidence-date` and a `Trend source max age` Limits row of 12, when the checker runs, then it returns the trend-age error; a row dated 12 months before passes; with no Limits row it returns `evidence: AGENTS.md Limits has no "Trend source max age" row`. — same file
- **AC-4:** Given `docs/evidence.md` and `docs/specs/_template.md`, then the evidence doc defines the four labels `data`, `practice`, `trend` and `judgment`, the template's frontmatter has `evidence-date`, its Open questions section contains the options table header `| Option | Basis | Evidence | Source |`, and `AGENTS.md` Conventions links `docs/evidence.md`. — same file
- **AC-5:** Given `write-spec`, `implement-spec` and `planner`, then each tells the agent to show options in the table from `docs/evidence.md` and to say `it is judgment` when the recommended option is `judgment` only; the planner's report format contains the table header. — `packages/harness/test/evidence.test.ts`
- **AC-6:** Given `reviewer`, then its report format puts a `Basis:` line under each Blocking and Should fix finding, and its Steps add a Should fix finding for a new spec option whose source is missing or a trend older than the Limits row. — same file
- **AC-7:** Given `retro` and `docs/retros/_template.md`, then each lesson names the `retro:collect` column it should move and its value this week, and the retro's Steps compare it with the previous retro's value. — same file

## Slices

| #   | ACs                    | What ships                                                                                                                                                                                   | Est. core lines |
| --- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4 | Walking skeleton: `docs/evidence.md`, the template's options table and `evidence-date`, `checkSpecEvidence()` in `pnpm check` with the exempt list, the Limits row and the Conventions line. | 300             |
| 2   | AC-5, AC-6             | The ask: `write-spec`, `implement-spec`, `planner` and `reviewer` present recommendations in the table and label judgment.                                                                   | 120             |
| 3   | AC-7                   | The loop: retro lessons name a measure, and the next retro checks it moved.                                                                                                                  | 80              |

Slice 1 has four criteria, within the five per slice, and touches one source file (`specs.ts`) plus docs, so no size sign applies.

## Open questions

- **Maximum age of a `trend` source.** → default: A.

  | Option                         | Basis           | Evidence                                                                                                                                                                             | Source                                                |
  | ------------------------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
  | **A. 12 months (recommended)** | trend, judgment | The Thoughtworks Technology Radar, a common industry trend source, publishes twice a year, so 12 months spans two editions. Older than that, AI-tooling advice has usually moved on. | https://www.thoughtworks.com/radar (vol. 34, 2026-04) |
  | B. 6 months                    | judgment        | Fresher, but one missed Radar edition fails a spec, and slower fields (testing, Git practice) change less often.                                                                     |                                                       |
  | C. 24 months                   | judgment        | Fewer failures, but lets two-year-old AI tooling advice through.                                                                                                                     |                                                       |

- **Where the evidence rules live.** → default: A.

  | Option                                                         | Basis    | Evidence                                                                                                                                       | Source                         |
  | -------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
  | **A. `docs/evidence.md`, linked from AGENTS.md (recommended)** | data     | `AGENTS.md` is 32,472 bytes against a cap that ratchets down to 16,000 (`docs/specs/context-budget.md`); a new section there works against it. | `wc -c AGENTS.md`              |
  | B. A new `AGENTS.md` section                                   | data     | Always in context, but adds about 2,000 bytes to a file that must shrink by half.                                                              | `docs/specs/context-budget.md` |
  | C. `.claude/rules/evidence.md`                                 | judgment | The context-budget spec plans `.claude/rules/`, but the directory does not exist yet; move it there when it does.                              | `ls .claude/rules`             |

- **Shape of an options table.** → default: A.

  | Option                                                                  | Basis    | Evidence                                                                                                                                                                                    | Source                      |
  | ----------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
  | **A. Option, Basis, Evidence, Source table per question (recommended)** | practice | MADR, a widely used Markdown decision-record template, lists "Considered Options" with pros and cons per option, then the chosen outcome. The Basis column is the addition this spec needs. | https://adr.github.io/madr/ |
  | B. A full MADR file per decision under `docs/decisions/`                | practice | Same template, but a file per question adds a second place to look; specs already hold their decisions.                                                                                     | https://adr.github.io/madr/ |
  | C. Keep one-line defaults, add `[data]`-style tags inline               | judgment | Smallest change, but a tag in prose is hard to check and hides the options that were not chosen.                                                                                            |                             |

- **Apply the check to existing specs?** → default: A.

  | Option                                                           | Basis | Evidence                                                                                                        | Source                               |
  | ---------------------------------------------------------------- | ----- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
  | **A. Exempt them by name, like `LEGACY_UNSLICED` (recommended)** | data  | 108 defaults in 21 specs, most already decided. `vertical-slices` used the same exempt-by-name list for slices. | `grep -c "default:" docs/specs/*.md` |
  | B. Rewrite them all in slice 1                                   | data  | Puts slice 1 far over the 400-line target.                                                                      | `AGENTS.md` Limits                   |

## Decisions

Product-owner decisions, dated.

- 2026-12-17: Sam approved the spec as drafted, with every open question at its default: trend sources at most 12 months old, the rules in `docs/evidence.md`, one options table per question, and existing specs exempt by name.

## Dependencies

None. `context-budget` (approved) shrinks `AGENTS.md`; this spec adds one line and one Limits row to it, both small.

## Live procedure results

None: every criterion is checked in `pnpm check`.
