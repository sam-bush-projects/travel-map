---
status: implemented
phase: harness
packages: [root, harness]
---

# learning-loop: weekly retro collector, retro issue and `retro` skill

Covers harness Layer 11.

## Problem

The harness has rules, skills, hooks and checks, but nothing turns its own mistakes into better rules. When a human has to fix or steer an agent's work, the lesson stays in a chat. This layer collects the week's facts, opens a weekly retro issue, and gives the human a `retro` skill. The skill finds the root cause of each hand fix and writes it into the harness.

## Scope

**In:**

- `scripts/retro-collect.mjs`, run as `pnpm retro:collect --since YYYY-MM-DD`. It is read-only and has no dependencies, like `pr-spec-path.mjs`. It reads GitHub through `gh api` (REST) and prints a Markdown summary of the PRs merged since that date.
- `.github/workflows/retro.yml`: a weekly scheduled workflow, plus `workflow_dispatch`. It runs the collector and opens a "Retro: week of <date>" issue. No AI model runs there, so it costs nothing beyond Actions minutes.
- `.claude/skills/retro/SKILL.md`: a human runs it in session, reading the issue.
- `docs/retros/README.md`, with how retros work and the **lessons log** table. `docs/retros/_template.md` is the retro file template.
- `AGENTS.md`: a Learning loop section, the `retro` row in the Skills table, Status, and the Architecture map rows.
- The skills spec and test change from four skills to five (see Open questions).

**Out:** (each item says where it goes instead)

- An AI model that writes the retro in CI → not built. The retro runs in session, on the maintainer's subscription. This follows the 2026-12-11 pr-loop decision.
- Dashboards or charts of the metrics over time → later, if the lessons log is not enough.
- Fixes found by a retro → each retro's own PR, or a new spec through `write-spec`.

## Behaviour

**Collector (`scripts/retro-collect.mjs`):**

- Usage: `pnpm retro:collect --since YYYY-MM-DD [--repo owner/name] [--input <file.json>]`.
  - `--since` is required and must be a real calendar date.
  - `--repo` defaults to `GITHUB_REPOSITORY`, then to the `origin` remote.
  - `--input` reads the same data from a JSON file instead of `gh`, for tests. It never calls the network.
- Data, through `gh api` (REST only):
  - the PRs merged on or after `--since`;
  - each PR's commits and their messages;
  - the check runs on each of those commits;
  - each PR's issue comments.
- For each merged PR, one table row:
  - number and title;
  - **agent commits** and **human commits**. A commit is an agent commit when its message has a `Co-Authored-By: Claude` trailer or a `Claude-Session:` line. Every other commit is a human commit. Merge commits and bot commits count in neither (`docs/specs/retro-collect-accuracy.md`).
  - **CI runs**: check runs summed over the PR's own commit SHAs. They are never matched by branch name, because one branch name is reused across PRs (`claude/project-thread-alfdcq` served PRs #9 to #15).
  - **red runs**: those check runs whose conclusion is `failure` or `timed_out`. A `cancelled` run was red until 2026-12-26 (`docs/specs/retro-collect-accuracy.md`).
  - **review rounds**: the highest round number on the PR body's `Reviewer (in session):` line, `0` for `not run`, or `?` (`docs/specs/retro-collect-week.md`).
  - **bot comments**: issue comments by a `[bot]` user.
  - a **flag**: `human fix` when a human commit comes after the first agent commit; `red CI` when red runs > 0.
- Output: a heading `## Retro data: <since> to <today>`, a totals line, then the table. When no PR was merged, it says `No PRs merged since <since>.` and exits 0.
- Errors: a bad or missing `--since`, an unreadable `--input`, invalid JSON, or a failed `gh` call each print one line starting `retro-collect:` to stderr and exit 1. `pnpm retro:collect` passes that exit code on.

**Weekly workflow (`retro.yml`):**

- Triggers: `schedule` on Mondays at 15:00 UTC (8 AM in Denver during winter), and `workflow_dispatch`.
- Permissions exactly: `contents: read`, `issues: write`, `pull-requests: read`, `actions: read`, `checks: read` (amended 2026-12-11: the check-runs API needs `checks: read`). Job timeout: 10 minutes.
- Steps: check out with `actions/checkout@v7`, set up Node from `.nvmrc`, run the collector with `--since` and `--until` set to the last full Monday to Sunday (UTC, `docs/specs/retro-collect-week.md`), and open an issue titled `Retro: week of <since>` with the output as its body, labelled `retro`. It uses only `GITHUB_TOKEN`: no other secret, and no `anthropics/` action.
- If the collector fails, the job fails and no issue is opened.

**`retro` skill**, with the five sections every skill has (Read first, Steps, Never, Stop and report if, Report). Steps:

1. Collect the data: read the latest `Retro:` issue, or run `pnpm retro:collect --since <date>`.
2. **Ask the human which tasks they fixed or steered by hand.** Nothing else records hook lockouts, rejected plans or chat corrections.
3. For each hand fix and each flagged PR, find the **root cause**: the missing rule, skill step or test, not just the symptom.
4. Write `docs/retros/<YYYY>-W<ww>.md` from `docs/retros/_template.md`.
5. Make small fixes, such as an `AGENTS.md` line or a skill step, in the retro's own PR (through `open-pr`). Send behaviour changes and new tests through `write-spec`.
6. Add each lesson to the lessons log in `docs/retros/README.md`, with date, lesson, where it was encoded, and a link.

**A retro never:**

- edits a test to make it pass;
- weakens a guardrail without the human agreeing;
- edits an approved spec's acceptance criteria.

**`docs/retros/_template.md`** has these `##` headings in order: Data, Hand fixes, Root causes, Changes made, Follow-up specs.

## Acceptance criteria

All test files are in `packages/harness/test/`. Fixtures are in `packages/harness/test/fixtures/retro/`.

- **AC-1:** Given the fixture `week.json` (four merged PRs), when `retro-collect.mjs --since 2026-12-07 --input week.json` runs (with `cleanEnv()`), then it exits 0, prints the `## Retro data:` heading, and prints a row per PR with the agent commits, human commits, CI runs, red runs, review rounds and bot comments the fixture implies. — `retro-collect.test.ts`
- **AC-2:** Given a fixture where two PRs share one branch name, and one commit has a re-run check, when the collector runs, then each PR's CI runs count only the check runs on its own commit SHAs. — `retro-collect.test.ts`
- **AC-3:** Given a PR whose human commit comes after an agent commit, then its row is flagged `human fix`. Given a PR with only agent commits and no red runs, then its row has no flag. — `retro-collect.test.ts`
- **AC-4:** Given a PR body with no `Reviewer (in session)` line, then its review rounds show `?`. Given `round 2 of 2`, they show `2`. — `retro-collect.test.ts`
- **AC-5:** Given a fixture with no PRs merged since the date, then it prints `No PRs merged since 2026-12-07.` and exits 0. — `retro-collect.test.ts`
- **AC-6:** Given each bad input, then the collector exits 1 with one stderr line starting `retro-collect:`. The cases are: no `--since`, `--since 2026-13-40`, `--since yesterday`, a missing `--input` file, and an `--input` file that is not JSON. And given `pnpm retro:collect --since bad`, then the exit code is non-zero. — `retro-collect.test.ts` (the `pnpm` case in `retro-collect.e2e.test.ts`)
- **AC-7:** Given `.github/workflows/retro.yml`, when parsed, then:
  - it triggers on `schedule` with cron `0 15 * * 1`, and on `workflow_dispatch`;
  - permissions are exactly the five above, and `timeout-minutes` is 10;
  - checkout is `actions/checkout` v7 or later;
  - a step runs `scripts/retro-collect.mjs` with `--since`;
  - the issue title starts with `Retro: week of`;
  - no step uses an `anthropics/` action, and no `secrets.` other than `GITHUB_TOKEN` appears.

  — `retro.test.ts`

- **AC-8:** Given `.claude/skills/retro/SKILL.md`, then it has the five skill sections. Its Steps, in order, collect the data, ask the human which tasks they fixed or steered by hand, find the root cause, write `docs/retros/<YYYY>-W<ww>.md` from the template, route small fixes to the retro's PR and behaviour changes to `write-spec`, and add to the lessons log. Its Never section has the three "a retro never" rules. — `retro.test.ts`
- **AC-9:** Given `docs/retros/README.md`, then it has a lessons log table with columns Date, Lesson, Encoded in, Link. Given `docs/retros/_template.md`, then its `##` headings are the five above, in order. — `retro.test.ts`
- **AC-10:** Given `AGENTS.md`, then:
  - the Learning loop section names `pnpm retro:collect`, `retro.yml`, the `retro` skill and `docs/retros/`;
  - the Skills table has a `retro` row;
  - the Commands block lists `pnpm retro:collect`.

  And the skills tests accept exactly five skills (skills AC-1 and AC-8, amended). — `retro.test.ts`, `skills.test.ts`

- **AC-11 (live procedure):** After merge, the maintainer runs `gh label create retro` once, then `gh workflow run retro.yml`. The run succeeds and opens one `Retro: week of <date>` issue whose table matches the PRs merged that week. Results recorded below.
- **AC-12 (live procedure):** After AC-11, the maintainer runs the `retro` skill in a session. It asks about hand fixes, writes `docs/retros/<YYYY>-W<ww>.md`, adds at least one lessons log row, and opens its PR through `open-pr`. Results recorded below.

## Open questions

Each has a default answer that applies if nobody answers.

- Who runs the weekly retro? → default: the maintainer (Sam), in a session, after the Monday issue opens.
- When does the workflow run? → default: Mondays at 15:00 UTC, which is 8 AM in Denver in winter and 9 AM in summer.
- How is an agent commit told from a human one? → default: a `Co-Authored-By: Claude` trailer or a `Claude-Session:` line, as every agent commit in this repo has.
- Where do review rounds come from, now that reviews run in session? → default: the `Reviewer (in session): … round N` line in the PR body, and `?` when it is missing. CI bot comments are counted separately.
- Open an issue in a week with no merged PRs? → default: yes, with the `No PRs merged` line, so a missed week is visible.
- The skills spec says "exactly four skills", and its AC-1 and AC-8 tests check that. → default: amend skills AC-1 and AC-8 to five, with a dated decision in `docs/specs/skills.md`. AC numbers stay as they are.

## Decisions

Product-owner decisions, dated.

- 2026-12-11: Spec approved by the product owner with all six defaults:
  - the maintainer runs the retro in session, after the Monday issue;
  - the workflow runs Mondays at 15:00 UTC;
  - a `Co-Authored-By: Claude` trailer or a `Claude-Session:` line marks an agent commit;
  - review rounds come from the PR body's `Reviewer (in session)` line, `?` when missing;
  - an issue opens even in a week with no merged PRs;
  - skills AC-1 and AC-8 are amended from four skills to five.
- 2026-12-11: Plan approved with its defaults:
  - the `--input` JSON mirrors the REST responses;
  - the table columns are PR, Title, Agent commits, Human commits, CI runs, Red runs, Review rounds, Bot comments and Flag, followed by a totals line;
  - several flags on one PR are joined with ", ";
  - HTML comments are stripped from the PR body before the round is read;
  - the workflow gets `checks: read`, which amends AC-7;
  - check runs are fetched with `filter=all`, so re-runs count;
  - commits are read in API order;
  - a future `--since` is valid and finds no PRs, and a repository that cannot be found is a `retro-collect:` error.
- 2026-12-16: vertical-slices AC-10 (PR 31) added a fourth PR to `week.json` and a `Core lines` column before Flag. AC-1 now says four merged PRs; its test already checks them.

## Dependencies

- skills (implemented): the five skill sections, and AC-1 and AC-8 to amend.
- pr-loop (approved): the `Reviewer (in session)` line in the PR template, and `open-pr` for the retro's PR.
- guardrails (approved): in a sandboxed local session, `pnpm retro:collect` runs inside the sandbox, where `GH_TOKEN` and `GITHUB_TOKEN` are hidden. So the skill reads the weekly issue first, and runs the collector only where `gh` is signed in outside the sandbox.
- test-pyramid (implemented): `cleanEnv()`, and the e2e tier for the `pnpm` exit-code case.

## Live procedure results

Filled in after merge for AC-11 and AC-12: date, command, result, link.

- **AC-11, 2026-12-13:** the `retro` label existed. The maintainer ran `gh workflow run retro.yml`. [Run 49141024226](https://github.com/sbush92/ai-bootstrap/actions/runs/49141024226) succeeded and opened [#18 Retro: week of 2026-12-06](https://github.com/sbush92/ai-bootstrap/issues/18). Its table lists 17 PRs, which matches the 17 PRs merged from 2026-12-09 to 2026-12-12. Passed.
- **AC-12, 2026-12-13:** the `retro` skill ran in a claude.ai project thread on issue #18. Hand fixes came from the build threads, and the maintainer was asked to add any that were missed. It wrote `docs/retros/2026-W50.md` and added lessons log rows to `docs/retros/README.md`. It opened [PR #19](https://github.com/sbush92/ai-bootstrap/pull/19) through `open-pr`. Passed.
