# Specs

Every change starts as a spec. Acceptance criteria become tests. Every harness layer has its own spec too.

## Workflow

1. Copy `_template.md` to `<slug>.md`. The slug is kebab-case and matches the test `describe('<slug>')`.
2. Draft it with `status: draft`. Add a row to the index below, in slug order, on one line with no padding, so that two PRs that each add a spec rarely conflict. Give each open question an options table with a basis and a source ([docs/evidence.md](../evidence.md)). `checkSpecEvidence()` checks it in `pnpm check`, except for the older specs exempt by name (`LEGACY_NO_EVIDENCE`).
3. A human approves it. Set `status: approved` and record the decision, dated, under **Decisions**.
4. Write failing `AC-n:` tests. Show that they fail.
5. Implement until the check command passes.
6. After merge, run any live procedures, record the results in the spec, set `status: implemented`, and delete the spec's handoff (`docs/handoffs/<slug>.md`) in the same PR. First move each lesson in it that still applies to the rule, skill or package `AGENTS.md` it belongs in, and each open follow-up to another open handoff (or a new one with `spec: none`).

**Only implement `approved` specs.**

## Acceptance criteria rules

- Number them `AC-1`, `AC-2`, … **Never renumber.** A dropped criterion is struck through, not deleted.
- Write each as **Given / When / Then** with an observable value (an exit code, an output line, a file).
- Cover failure paths, not only the happy path.
- Name the test file that proves each criterion.
- Tests: `describe('<slug>', …)` containing `it('AC-n: …', …)`, so `grep -rn "AC-n:"` finds the proof.
- **Live procedure:** a criterion only a human or a live system can check (a CI run, a GitHub setting). The spec gives the exact commands and expected output. Until results are recorded, the index shows `approved (AC-n pending after merge)`.

## Slice rules

- Every spec has a `## Slices` table after its criteria: `#`, `ACs`, `What ships`, `Est. core lines`. One slice is one PR.
- Each criterion (not struck through) is in exactly one slice. A slice names only criteria the spec has.
- Slice 1 is the **walking skeleton**: the thinnest path that touches every part the spec needs. Its `What ships` starts with `Walking skeleton:`.
- `Core lines per slice` is the target, for planning; `checkSpecSlices()` fails a slice estimated over it. `Core lines per slice, hard cap` is the stop: over it, split the slice unless the human approves. `Acceptance criteria per slice` stays a budget. All three are `AGENTS.md` Limits rows.
- Core lines are additions plus deletions, measured with `git diff -w` (whitespace-only changes don't count), without lockfiles and `test/fixtures/` files.
- `pnpm slice:size` measures a change's core lines and the specs it touches; `open-pr` stops and asks the human when it exits 1.
- `checkSpecSlices()` in `packages/harness/src/specs.ts` checks these rules in `pnpm check`. Specs written before slices are exempt by name (`LEGACY_UNSLICED`).

### Size signs

A slice is planned, built and reviewed against these. One that shows a sign is split or merged, or the plan or PR says why it stays.

Too big:

- **Two intents:** the slice ships two behaviours with different rules (for example create and update). Check: its `What ships` needs "and" to join two things a user would ask for separately.
- **Wide context:** understanding the slice means reading unrelated areas. Check: it changes more than 4 source files outside tests and docs, or files in two unrelated areas.
- **Generic helper inside the slice:** the slice builds a general utility that other slices would want. Check: move it to a domain module or a shared package, in its own slice.
- **Heavy test setup:** a test needs more than 3 fakes of external dependencies (database, network, a service) at once.

Too small:

- **Pass-through:** the slice adds code that only forwards to a shared module, with no rule or criterion of its own. Merge it into the slice that uses it.
- **Copied boilerplate:** the same validation or mapping is repeated across several small files. Group it.

## Status values

| Status        | Meaning                                                |
| ------------- | ------------------------------------------------------ |
| `draft`       | Being written. Do not implement.                       |
| `approved`    | A human approved it. Ready to implement.               |
| `implemented` | Merged, every criterion proven, live results recorded. |
| `superseded`  | Replaced. Link the replacement at the top.             |

## Index

<!-- prettier-ignore -->
| Spec | Phase | Packages | Status |
| --- | --- | --- | --- |
| [agent-commits](agent-commits.md) | harness | root, harness | implemented |
| [agent-queue](agent-queue.md) | harness | root, harness | implemented |
| [agent-setup](agent-setup.md) | harness | root, harness | superseded |
| [approval-rules](approval-rules.md) | harness | root, harness | approved (AC-5 pending after merge) |
| [commit-conventions](commit-conventions.md) | harness | root, harness | approved (AC-7 pending after merge) |
| [conflict-autofix](conflict-autofix.md) | harness | root, harness | implemented |
| [context-budget](context-budget.md) | harness | root, harness | implemented |
| [cross-pr-conflicts](cross-pr-conflicts.md) | harness | root, harness | approved (AC-6, AC-8 pending after merge) |
| [evidence-based-recommendations](evidence-based-recommendations.md) | harness | root, harness | implemented |
| [fast-feedback](fast-feedback.md) | harness | root, harness | implemented |
| [grill-me](grill-me.md) | harness | root, harness | approved (AC-5 pending after merge) |
| [guardrails](guardrails.md) | harness | root, harness | approved (AC-9 step 8, AC-14 pending after merge; AC-14 passed before merge) |
| [harness-foundation](harness-foundation.md) | harness | root | implemented |
| [hooks](hooks.md) | harness | root, harness | implemented |
| [japan-replay](japan-replay.md) | product | web | implemented |
| [journey-pacing](journey-pacing.md) | product | web | implemented |
| [learning-loop](learning-loop.md) | harness | root, harness | implemented |
| [mcp](mcp.md) | harness | root, harness | implemented |
| [merge-main-before-push](merge-main-before-push.md) | harness | root, harness | approved (AC-5 pending after merge) |
| [model-selection](model-selection.md) | harness | root, harness | approved (AC-5 pending after merge) |
| [pr-loop](pr-loop.md) | harness | root, harness | approved (AC-8 case 4 pending after merge) |
| [pre-push-review](pre-push-review.md) | harness | root, harness | implemented |
| [public-launch](public-launch.md) | product | web, harness | approved (AC-5, AC-9 pending after merge) |
| [refactor-step](refactor-step.md) | harness | root, harness | implemented |
| [replay-awake](replay-awake.md) | product | web | approved (AC-5 pending after merge) |
| [replay-prototype](replay-prototype.md) | product | web | implemented |
| [replay-zoom](replay-zoom.md) | product | web | implemented |
| [retro-collect-accuracy](retro-collect-accuracy.md) | harness | root, harness | implemented |
| [retro-collect-week](retro-collect-week.md) | harness | root, harness | approved (AC-5 pending after merge) |
| [review-verdicts](review-verdicts.md) | harness | root, harness | approved (AC-5 and AC-13 pending after merge) |
| [session-per-slice](session-per-slice.md) | harness | root, harness | approved (AC-7 pending after merge) |
| [setup-check](setup-check.md) | harness | root, harness | implemented |
| [skills](skills.md) | harness | root, harness | implemented |
| [slice-sizing](slice-sizing.md) | harness | root, harness | implemented |
| [subagents](subagents.md) | harness | root, harness | implemented |
| [template-sync](template-sync.md) | harness | root, harness | approved (AC-8 pending after merge) |
| [test-pyramid](test-pyramid.md) | harness | root, test-utils, harness | implemented |
| [timeline-import](timeline-import.md) | product | web | implemented |
| [usage-handoff](usage-handoff.md) | harness | root, harness | approved (AC-6 pending after merge) |
| [vertical-slices](vertical-slices.md) | harness | root, harness | implemented (AC-12 failed: slice 1 over budget) |
| [worldwide-map](worldwide-map.md) | product | web | approved (AC-13 pending after merge) |
