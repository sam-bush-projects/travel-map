# Retro: <YYYY>-W<ww>

Week of <YYYY-MM-DD>. Run by <name> with the `retro` skill.

## Data

Paste the `Retro: week of <date>` issue's table, or the `pnpm retro:collect` output. Link the issue.

Compare each measure the previous retro named with this week's data. If it named none, or there is no earlier retro, say "None".

| Lesson | Measure | Value then | Value now |
| ------ | ------- | ---------- | --------- |

## Hand fixes

Each task the human fixed or steered by hand: what happened, the PR or session, and the flagged rows it explains. Include hook lockouts, rejected plans and chat corrections.

## Root causes

For each hand fix, flagged PR and measure that did not improve: the missing rule, skill step or test, not just the symptom.

## Changes made

Small fixes made in this retro's PR: file and one line on what changed.

Then table each lesson. Measure is the `pnpm retro:collect` column it should move, or `no column measures this`. This week is its value with the number of PRs, for example `10 red runs in 28 PRs`.

| Lesson | Measure | This week |
| ------ | ------- | --------- |

## Follow-up specs

Behaviour changes and new tests sent through `write-spec`: the spec slug and its status.
