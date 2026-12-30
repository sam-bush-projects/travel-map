---
name: retro
description: Runs the weekly retro, finds the root cause of each hand fix and writes the lesson into the harness. Use when the weekly Retro issue opens, or the human asks for a retro of recent work.
---

# retro

The harness learns from its own mistakes here. You collect the week's facts, ask the human what they had to fix, find each root cause and encode the lesson where the next agent will read it.

## Read first

- `docs/specs/learning-loop.md`: what the collector counts and what a retro never does.
- `docs/retros/README.md`: how retros work, and the lessons log.
- `docs/retros/_template.md`: the sections of a retro file.
- The two most recent retro files in `docs/retros/`, if any, so a lesson is not logged twice.
- `AGENTS.md` (in context): Conventions, Boundaries, Limits and Guardrails.
- `docs/setup.md`: the human setup ledger.

## Steps

1. Collect the data. Read the latest `Retro:` issue (labelled `retro`), for example with `gh issue list --label retro --limit 1`. If there is none, run `pnpm retro:collect --since <YYYY-MM-DD> --until <YYYY-MM-DD>`, with the dates of the last full Monday to Sunday (UTC). In a sandboxed session the sandbox hides `GH_TOKEN` and `GITHUB_TOKEN`, so the collector may fail there; then ask the human to run it where `gh` is signed in, or to paste the issue.
   Then run `pnpm setup:check`. Each `fail` line, and each `info live-procedures` line pending for more than a week, is a finding. The sandbox hides `GH_TOKEN`, so it may fail with a `setup-check:` error in session; then ask the human to run it where `gh` is signed in and paste the output.
   Then compare each measure the previous retro (the latest `docs/retros/<YYYY>-W<ww>.md`) named with its value in this week's data. It goes in the table under Data. Leave out a lesson marked `no column measures this`. With no earlier retro, or one that named no measures, write "None". A measure that did not improve, unless it is already at its best, is a finding for step 3.
2. **Ask the human which tasks they fixed or steered by hand** this week. Nothing else records hook lockouts, rejected plans or chat corrections. Also ask about each row flagged `human fix` or `red CI`.
3. For each hand fix, each flagged PR and each measure that did not improve, find the **root cause**: the missing rule, skill step or test that let it happen, not just the symptom. Read the PR's diff, commits and CI logs to confirm it.
4. Write `docs/retros/<YYYY>-W<ww>.md` (ISO year and week) from `docs/retros/_template.md`. Fill in every section; write "None" where a section is empty.
   In the table under Changes made, name the `pnpm retro:collect` column each lesson should move and its value this week, from the collected table or its totals line. Weeks differ in PR count, so record the number of PRs too, for example `10 red runs in 28 PRs`. If no column covers a lesson, write `no column measures this`.
5. Route each fix:
   - small fixes, such as an `AGENTS.md` line or a skill step, go in this retro's own PR, opened through `open-pr`;
   - behaviour changes and new tests go through `write-spec`, one spec each. List them under Follow-up specs.
6. Add each lesson to the lessons log in `docs/retros/README.md`: date (YYYY-MM-DD), the lesson in one line, where it was encoded, and a link to the retro file or spec.
7. Run `pnpm format`, then `pnpm check`.

## Never

- Never edit a test to make it pass, and never skip or weaken one.
- Never weaken a guardrail (sandbox, permission rules, hooks, credential scan) without the human agreeing in this conversation.
- Never edit an approved spec's acceptance criteria. Propose a change through `write-spec` instead.
- Never record a lesson without its root cause, or blame a person; lessons are about the harness.
- Never merge, approve or push to `main`. `open-pr` step 13 says when the PR is queued.

## Stop and report if

- The human reports no hand fixes, no row is flagged and step 1 left no measure for step 3. Write the retro file anyway, with "None" in each section except Data, which still compares the previous retro's measures, and ask before opening a PR.
- A root cause needs a guardrail weakened, or an approved spec changed.
- The collector fails and no `Retro:` issue exists.
- `pnpm check` fails for a reason unrelated to the retro.

## Report

Tell the human, in this order:

- the retro file path and the week it covers;
- each of the previous retro's measures, and whether it improved;
- each hand fix with its root cause, one line each;
- the changes made in this PR, and the follow-up specs with their status;
- the lessons log rows added;
- the last line of `pnpm check`, and the PR link if `open-pr` ran.
