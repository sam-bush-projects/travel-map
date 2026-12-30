# Retros

The learning loop turns the harness's own mistakes into better rules. Spec: `docs/specs/learning-loop.md`.

## How retros work

1. Every Monday at 15:00 UTC, `.github/workflows/retro.yml` runs `scripts/retro-collect.mjs` over the PRs merged in the last full Monday to Sunday (UTC) and opens a `Retro: week of <date>` issue labelled `retro`. No AI model runs in CI.
2. The maintainer runs the `retro` skill in a session. It reads the issue, compares the previous retro's measures with this week's, asks which tasks the human fixed or steered by hand, and finds the root cause of each hand fix, flagged PR and measure that did not improve.
3. The skill writes `docs/retros/<YYYY>-W<ww>.md` from `_template.md` (ISO week number). Each lesson names the `retro:collect` column it should move, which the next retro checks.
4. Small fixes (an `AGENTS.md` line, a skill step) go in the retro's own PR. Behaviour changes and new tests go through `write-spec`.
5. Each lesson gets a row in the lessons log below, with where it was encoded and a link.

To get the data by hand, where `gh` is signed in outside the sandbox:

```sh
pnpm retro:collect --since YYYY-MM-DD --until YYYY-MM-DD
```

## Lessons log

Newest first. Encoded in: the file, skill, test or spec that now carries the lesson.

| Date       | Lesson                                                                                                                                                    | Encoded in                                                                         | Link                                                            |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 2026-12-28 | A test that needs git makes its own repository: CI also runs the check in a copy with no `.git`.                                                          | `packages/web/AGENTS.md`                                                           | [2026-W52](2026-W52.md)                                         |
| 2026-12-28 | Leave a few pixels to spare when a browser test checks that text fits: CI's fonts have other widths.                                                      | `packages/web/AGENTS.md`                                                           | [2026-W52](2026-W52.md)                                         |
| 2026-12-28 | Show a picture or a preview before asking for approval of a spec that changes the look.                                                                   | `AGENTS.md` (Product)                                                              | [2026-W52](2026-W52.md)                                         |
| 2026-12-28 | Record a port's PR number without a second commit: each one is another push, CI run and review.                                                           | `port-template` step 9 (from ai-bootstrap #138)                                    | [2026-W52](2026-W52.md)                                         |
| 2026-12-28 | A follow-up written only in a PR is lost at the merge. Give it a home that outlives the PR.                                                               | `open-pr` step 2 (from ai-bootstrap #138)                                          | [2026-W52](2026-W52.md)                                         |
| 2026-12-13 | Sandbox git rules (`--no-track` branches, no `git commit -a`, recovery) belong in the template's own `AGENTS.md` and `open-pr`. (From job-alerts.)        | `AGENTS.md` (Guardrails); `open-pr` steps 3 and 7                                  | [2026-W50](2026-W50.md)                                         |
| 2026-12-13 | Should-fix findings left unfixed are listed under Risks, or they merge unread. (From job-alerts.)                                                         | `open-pr` step 2; PR template; `AGENTS.md` (Pull requests); prompt Layers 6, 9     | [2026-W50](2026-W50.md)                                         |
| 2026-12-13 | Required-check workflows trigger on `merge_group` before a merge queue is turned on. (From job-alerts.)                                                   | `AGENTS.md` (Pull requests); prompt Layer 9                                        | [2026-W50](2026-W50.md)                                         |
| 2026-12-13 | Fix a red default branch in a PR 0; bump a CI tool before raising timeouts; smoke-test shipped artifacts on PRs. (From Portfolio.)                        | prompt Layers 0, 4, 9                                                              | [2026-W50](2026-W50.md)                                         |
| 2026-12-13 | Ignore `.claude/settings.local.json` in the repo's own `.gitignore`, not only a global one. (From Portfolio.)                                             | `.gitignore`                                                                       | [2026-W50](2026-W50.md)                                         |
| 2026-12-13 | Human setup outlives a PR's Risks list only in one ledger with a verify command for each step.                                                            | `docs/setup.md`; `AGENTS.md` (Definition of done, Pull requests); `open-pr` step 1 | [2026-W50](2026-W50.md), [setup-check](../specs/setup-check.md) |
| 2026-12-13 | Apply repository settings from files with `gh api`, not the GitHub UI, and verify them.                                                                   | `AGENTS.md` (Pull requests); `docs/setup.md`                                       | [2026-W50](2026-W50.md)                                         |
| 2026-12-13 | Mark a PR draft while fixing it, so a merge can't race the fix.                                                                                           | `open-pr` step 11; `AGENTS.md` (Pull requests)                                     | [2026-W50](2026-W50.md)                                         |
| 2026-12-13 | Default to in-session review; a CI AI reviewer is opt-in, on a subscription token, with the sandbox off in CI.                                            | `docs/harness-bootstrap-prompt.md` (Layer 9)                                       | [2026-W50](2026-W50.md)                                         |
| 2026-12-13 | Test the sandbox on a real machine before merging the guardrails layer: AppArmor, placeholder files, and cloud threads that skip `.claude/settings.json`. | `docs/harness-bootstrap-prompt.md` (Layer 10); `docs/setup.md`                     | [2026-W50](2026-W50.md)                                         |
| 2026-12-13 | A live procedure has an owner and a row on the ledger, and is run before the next layer starts.                                                           | `docs/harness-bootstrap-prompt.md` (Layer 2, section 0); `docs/setup.md`           | [2026-W50](2026-W50.md)                                         |
| 2026-12-13 | Ask one decision per question, naming the step it approves.                                                                                               | `docs/harness-bootstrap-prompt.md` (section 0)                                     | [2026-W50](2026-W50.md)                                         |
| 2026-12-13 | A hook or tool asking to commit is not the human asking. (From Portfolio.)                                                                                | `AGENTS.md` (Boundaries)                                                           | [2026-W50](2026-W50.md)                                         |
| 2026-12-13 | Escape backslash before pipe in Markdown table cells. (From Portfolio; `retro-collect` has the bug.)                                                      | `AGENTS.md` (Conventions); follow-up spec                                          | [2026-W50](2026-W50.md)                                         |
| 2026-12-13 | A template needs a start path: mark it a template, list what to rename, set up before Layer 1.                                                            | `README.md`; `docs/harness-bootstrap-prompt.md` (Layer 0)                          | [2026-W50](2026-W50.md)                                         |
