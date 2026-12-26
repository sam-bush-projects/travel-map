---
status: implemented # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
---

# vertical-slices: plan, build and ship every spec in thin end-to-end slices

## Problem

The template's workflow treats a spec as one batch. The spec template has no slicing step. The planner lists files in layer order ("tests first, then source, then docs"), and `implement-spec` runs each agent once over every criterion. Nothing checks PR size. The template's own history shows the result: 7 of 11 layer PRs changed more than 650 core lines, and 6 of 17 PRs were follow-ups (evaluation of PRs #1–#17, 2026-12-13). A project that copies the template inherits this, so its agent builds features in horizontal layers. Its maintainer gets large PRs that are hard to review.

## Scope

**In:**

- A **Slices** section in `docs/specs/_template.md`, and slice rules in `docs/specs/README.md`. Slice 1 is a walking skeleton: the thinnest path that touches every part the spec needs.
- A spec checker (`checkSpecSlices()` in `packages/harness/src/specs.ts`) that `pnpm check` runs. It checks that every criterion is in exactly one slice and that each slice is within budget.
- Two Limits rows in `AGENTS.md`: core lines per slice, and criteria per slice.
- `AGENTS.md` Conventions: "One slice per PR" replaces "One layer or feature per PR".
- `write-spec` groups criteria into slices before asking for approval.
- `planner`, `test-writer`, `implementer` and `implement-spec` work one slice at a time: red, green, commit, then ask before the next slice.
- `scripts/slice-size.mjs`, behind `pnpm slice:size`, measures a diff's core lines and the specs it touches.
- `open-pr` stops on an over-budget or mixed diff. The PR template gets a `Slice:` line.
- The `reviewer` checks slice discipline and reports it under Should fix.
- `retro-collect` gets a `Core lines` column and a `follow-up` flag.
- The bootstrap prompt (`docs/harness-bootstrap-prompt.md`) teaches slices: section 0, Layer 2, section 2 and section 3.
- An example product spec cut into slices, under `docs/examples/`.
- **Golden slice:** one reference slice that new features copy. `AGENTS.md` has a `Golden slice` section that names its spec and files. The template ships a small example under `docs/examples/golden-slice/`. A project replaces it with its own first sliced feature. `write-spec` and `planner` read it, and the planner's file list follows its structure.
- **Shared invariants in domain entities:** rules that more than one slice depends on (pricing math, state transitions, permissions) live in domain modules, not in slice handlers. A rule in `AGENTS.md` Dependency rules says this. The planner lists the invariants a slice touches and where each one lives. The reviewer flags an invariant re-implemented in a handler.

**Out:** (each item says where it goes instead)

- Shrinking config-checker fixtures with a base file plus patches → its own spec.
- Moving live-procedure recording into the weekly retro PR → the `learning-loop` spec, if the retro shows it's still needed.
- Reordering the harness build in the prompt (Layers 0–11 stay in order; each layer's spec is sliced) → see Open questions.
- Adding a slice number to the reviewer's input. The reviewer still gets only the spec path and the base ref, and works out the slice from the Slices table → no change to the `subagents` or `skills` specs.
- A lint rule that enforces domain boundaries in code → a project adds one for its own stack (for example `eslint-plugin-boundaries`); the template has no product code to lint.
- Adding a Slices section to specs that are already approved or implemented → they're exempt by name (see Behaviour).

## Behaviour

- **Core lines:** additions plus deletions in a diff, excluding lockfiles (`pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`) and files under any `test/fixtures/` directory.
- **Slices table:** under `## Slices`, the columns are `#`, `ACs`, `What ships` and `Est. core lines`. `ACs` lists criteria such as `AC-1, AC-3`. Slice 1's `What ships` starts with `Walking skeleton:`.
- **`checkSpecSlices(specsDir, agentsMd)`** returns one message per problem, each naming the spec file and the slice number where there is one:
  - the spec has no `## Slices` table;
  - a criterion in `## Acceptance criteria` (not struck through) is in no slice, or in more than one;
  - a slice names a criterion the spec doesn't have;
  - a slice has more criteria than the Limits budget, or its `Est. core lines` is over the Limits budget;
  - slice 1's `What ships` doesn't start with `Walking skeleton:`.
  - Specs named in `LEGACY_UNSLICED`, the specs that exist when this merges, are skipped. Budgets are read from the `AGENTS.md` Limits table, not hard-coded.
- **`pnpm slice:size [--base <ref>]`** (default base `origin/main`) diffs the merge base with `<base>` against the working tree. It prints one line, `slice-size: <n> core lines (budget <b>), specs touched: <list or none>`. It exits 0 within budget with at most one spec touched, 1 when over budget or touching more than one spec, and 2 with one `slice-size:` line on stderr when git fails. Changes to `docs/specs/README.md` and `docs/specs/_template.md` don't count as touching a spec.
- **Golden slice section:** `AGENTS.md` `## Golden slice` lists the reference spec and its files, one per line, as backticked paths, each tagged with a role from `spec`, `domain`, `handler`, `test`, `doc`. `checkGoldenSlice()` checks that every listed path exists, that the roles include `spec`, `domain`, `handler` and `test`, and that the spec passes `checkSpecSlices()`.
- **Per-slice build:** `implement-spec` gets the plan approved once, then for each slice runs `test-writer` (that slice's criteria only), checks the tests fail for the right reason, runs `implementer`, runs `pnpm check`, runs `reviewer`, and stops. It asks the human whether to commit the slice; on yes it commits through `open-pr` (stage named files, `git commit -F -`). The human chooses: open this slice's PR, or go on to the next slice on a branch stacked on this one.

## Acceptance criteria

- **AC-1:** Given `docs/specs/_template.md`, when the test reads it, then it has a `## Slices` section after `## Acceptance criteria`, with a table whose header is `#`, `ACs`, `What ships`, `Est. core lines`. `docs/specs/README.md` has a "Slice rules" section that names the walking skeleton and the Limits budgets. — `packages/harness/test/vertical-slices.test.ts`
- **AC-2:** Given fixture spec directories under `packages/harness/test/fixtures/slices/`, when `checkSpecSlices()` runs, then a good spec gives no messages. Each bad fixture gives exactly one message naming the file and the problem: no Slices table, a criterion in no slice, a criterion in two slices, an unknown criterion, too many criteria, too many core lines, no walking skeleton. A spec in `LEGACY_UNSLICED` gives none. — `vertical-slices.test.ts`
- **AC-3:** Given the repo's `docs/specs/`, when `pnpm check` runs, then `checkSpecSlices()` returns no messages. This spec is not in `LEGACY_UNSLICED`, so it is checked too. — `vertical-slices.test.ts`
- **AC-4:** Given `AGENTS.md`, when the test reads it, then the Limits table has `Core lines per slice` = `400` and `Acceptance criteria per slice` = `5`, both set in `packages/harness/src/specs.ts`. Conventions says "One slice per PR", and the phrase "One layer or feature per PR" is gone. Given a copy of the Limits table with the budget at 100, then the good fixture spec fails on core lines. — `vertical-slices.test.ts`
- **AC-5:** Given `write-spec`, when the test reads its Steps, then one step groups the criteria into slices with slice 1 as a walking skeleton. The approval request in that skill shows the Slices table. Stop and report if lists a slice over budget. — `vertical-slices.test.ts`
- **AC-6:** Given the agent files and `implement-spec`, when the test reads them:
  - the `planner` Steps plan files per slice, in red, then green, then docs order;
  - its Report format has a `### Slice` heading;
  - the `test-writer` and `implementer` Inputs name the slice;
  - `implement-spec` Steps loop over slices, commit each slice, and stop to ask before the next one;
  - the existing `skills` AC-7 test (reviewer gets only the spec path and the base ref) still passes.

  — `vertical-slices.test.ts`

- **AC-7:** Given a temp git repo (made with `cleanEnv()`) with a 50-line source change, a 3,000-line `pnpm-lock.yaml` change and a 500-line `test/fixtures/` change, when `slice-size.mjs --base <base>` runs, then stdout is `slice-size: 50 core lines (budget 400), specs touched: none` and the exit code is 0. With a 450-line source change, the exit code is 1. With changes to two spec files, the exit code is 1 and both are named. With a base ref that doesn't exist, stderr has one `slice-size:` line and the exit code is 2. — `packages/harness/test/slice-size.test.ts`
- **AC-8:** Given `open-pr` and `.github/pull_request_template.md`, when the test reads them, then `open-pr` step 1 runs `pnpm slice:size` and stops to ask the human on exit 1. The PR template has a `Slice: <n> of <m>` line under its Spec section. `package.json` has `slice:size`, and `AGENTS.md` Commands lists it. — `vertical-slices.test.ts`
- **AC-9:** Given `reviewer.md`, when the test reads its Steps, then they have it:
  - find the slice the diff implements from the spec's Slices table;
  - report changes outside that slice's criteria, a second concern in the diff, and core lines over budget, under Should fix;
  - in CI, measure with `git diff --numstat` (pnpm is denied there).

  — `vertical-slices.test.ts`

- **AC-10:** Given the `retro-collect` fixture `week.json`, extended with per-file PR stats and a PR titled `Record …`, when the collector runs, then the table has a `Core lines` column with lockfile and fixture lines excluded, and that PR's Flag has `follow-up`. — `packages/harness/test/retro-collect.test.ts`
- **AC-11:** Given `docs/harness-bootstrap-prompt.md`, when the test reads it, then:
  - section 0 says "One slice per PR";
  - Layer 2's Build lists the Slices section and the walking skeleton;
  - section 2's workflow loops per slice;
  - section 3 lists the slice check;
  - the version line says 2.2.

  `docs/examples/sliced-feature-spec.md` passes `checkSpecSlices()`, and its slice 1 is a walking skeleton. — `vertical-slices.test.ts`

- **AC-12 (live procedure):** After slice 4 merges, the maintainer runs `pnpm retro:collect --since <slice 1 merge date>`. Every PR for this spec shows `Core lines` ≤ 400 and no `follow-up` flag. Results recorded below.
- **AC-13:** Given `AGENTS.md`, when `checkGoldenSlice()` runs, then every path in the `Golden slice` section exists, the roles include `spec`, `domain`, `handler` and `test`, and the named spec passes `checkSpecSlices()`. Given fixtures with a missing path, a missing `domain` role, or a spec with no walking skeleton, it returns one message each, naming the problem. The `write-spec` Read first and the `planner` Steps name the golden slice, and the planner copies its file structure. In the golden-slice example, the handler imports its rule from the domain file and has no copy of it. — `vertical-slices.test.ts`
- **AC-14:** Given `AGENTS.md`, when the test reads Dependency rules, then a rule says shared invariants live in domain modules and slice handlers call them, never re-implement them. The `planner` Report format has an `### Invariants` table (invariant, domain module, slices that use it). The `reviewer` Steps flag an invariant re-implemented in a handler, under Should fix. — `vertical-slices.test.ts`

## Slices

| #   | ACs                          | What ships                                                                                                                                                                                               | Est. core lines |
| --- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the template has Slices, `pnpm check` enforces them with budgets from Limits, and `write-spec` writes them. A new spec is sliced from this PR on.                                      | 380             |
| 2   | AC-6, AC-14                  | Build loop: the planner, test-writer, implementer and `implement-spec` work one slice at a time, with a commit and a stop after each. The planner and reviewer keep shared invariants in domain modules. | 300             |
| 3   | AC-7, AC-8, AC-9             | PR gate: `pnpm slice:size`, the `open-pr` stop, the PR template's `Slice:` line, and the reviewer's slice-discipline check.                                                                              | 360             |
| 4   | AC-10, AC-11, AC-12          | Measure and teach: retro core lines and the follow-up flag, bootstrap prompt v2.2, and the example sliced spec.                                                                                          | 250             |
| 5   | AC-13                        | Golden slice: the example's domain module, handler and test, the `AGENTS.md` section and `checkGoldenSlice()`.                                                                                           | 260             |

## Open questions

Each has a default answer that applies if nobody answers.

- What's the budget? → default: 400 core lines and 5 criteria per slice, as Limits rows a project can change. Options: 250 / 400 / 600 lines.
- What happens over budget: stop or warn? → default: `open-pr` stops and asks. The human may approve one over-budget PR, and the PR lists it under Risks. The spec checker always fails.
- One PR per slice, or stacked commits in one PR? → default: one PR per slice. `implement-spec` stops after each slice, and the human can say "continue" to stack the next one.
- Does the reviewer get the slice number? → default: no. It keeps getting only the spec path and the base ref, and works out the slice itself. This keeps the `subagents` and `skills` specs unchanged.
- Should existing specs be backfilled with Slices? → default: no. They are listed in `LEGACY_UNSLICED`, and a spec leaves the list when it's next changed.
- What does the template's golden slice contain, given it holds no product? → default: a tiny worked example under `docs/examples/golden-slice/`: a sliced spec, a domain module with one invariant, a handler that calls it, and its test, type-checked and tested by `pnpm check` so it can't rot. A project replaces it with its first real slice. Option: a Markdown walkthrough only, no code.
- Should AC-14 also add a lint rule? → default: no; the template has no product code. The prompt tells a project to add a boundary lint rule for its stack.
- Should the bootstrap prompt reorder the harness build into a skeleton-first sequence? → default: no. Layers 0–11 keep their order, and each layer's spec is sliced, with slice 1 its walking skeleton.

## Decisions

Product-owner decisions, dated.

- 2026-12-13 (slice 4 plan): slice 4 re-estimated at about 500 core lines, so it splits: slice 4 is AC-10 to AC-12, slice 5 is AC-13. AC-12's wording stays; it covers the PRs for slices 1 to 4. A `follow-up` PR is one whose title starts with the word `Record`. Extending `week.json` for AC-10 changes the learning-loop AC-1 test's expected values (4 PRs, a `Core lines` column); `learning-loop.md` is updated in its own PR. The `slice:size` Behaviour now says what slice 3 shipped: merge base, and `_template.md` excluded.
- 2026-12-13: approved with every default: 400 core lines and 5 criteria per slice; `open-pr` stops and asks when over budget; one PR per slice; the reviewer still gets only the spec path and base ref; existing specs exempt by name; layer order kept in the prompt; the golden slice is a tested example under `docs/examples/golden-slice/`; no lint rule in the template.
- 2026-12-13 (slice 2 plan): the golden-slice handler check moves from AC-14 to AC-13, so slice 2 ships on its own. "Commit each slice" means: ask the human after each slice and, on yes, commit through `open-pr`; agents still commit only when the human asks.
- 2026-12-13: pair slices with two guardrails: a golden reference slice that new features copy, and shared invariants kept in domain entities, not slice handlers.
- 2026-12-13: the template's main goal is to make copied projects' agents work in vertical slices, not horizontal layers. The harness's own future changes follow the same rules.
- 2026-12-26 (`approval-rules`): "ask the human after each slice and, on yes, commit" is replaced. An approved spec covers the commit, push and PR of its slices without asking; each slice still gets its own session. See `docs/specs/approval-rules.md`.

## Dependencies

- subagents, skills (the agents and skills it changes), pr-loop (PR template), learning-loop (`retro-collect`).

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.

- **AC-12, 2026-12-16:** after slice 5 merged, ran `node scripts/retro-collect.mjs --since 2026-12-13 --repo sam-bush-projects/ai-bootstrap` in a cloud thread with `gh` signed in. No vertical-slices PR has a `follow-up` flag. Core lines: [PR 24](https://github.com/sam-bush-projects/ai-bootstrap/pull/24) (slice 1) 441, PR 27 193, PR 30 399, PR 31 255, PR 34 341. **Failed:** slice 1 is over the 400 budget. It merged before `pnpm slice:size` and the `open-pr` stop existed (slice 3), and its estimate was 380. The product owner chose to record it as failed (2026-12-16).
