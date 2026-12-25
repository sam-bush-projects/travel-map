---
status: implemented # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
---

# slice-sizing: judge slices by shape first, with a line target and a hard cap as backstops

## Problem

The vertical-slices layer sizes a slice by one number: 400 core lines, a hard stop in `open-pr`. The number misfires both ways. Slice 1 of vertical-slices ([PR 24](https://github.com/sam-bush-projects/ai-bootstrap/pull/24)) failed its live check at 441 lines, and the merge-main slice reached 449 lines, about 60 of them Prettier realigning Markdown tables, so the maintainer had to split a slice that was one concern. Meanwhile nothing flags a slice that is the wrong shape: two user intents under 400 lines, or a 15-line pass-through that should join its neighbour. The maintainer, and every project that copies the template, needs size rules that look at shape first and use lines only as a backstop.

## Scope

**In:**

- **Size signs** in `docs/specs/README.md` Slice rules: four "too big" signs and two "too small" signs, each with a concrete check (Behaviour).
- `write-spec` checks the signs when it groups criteria into slices. The `planner` writes a `Size signs:` line per slice. The `reviewer` checks the signs and reports them under Should fix.
- A **target and a hard cap** instead of one budget. `Core lines per slice` (400) stays and means the target; a new Limits row `Core lines per slice, hard cap` (600) is the stop.
- `pnpm slice:size` ignores **whitespace-only changes** (`git diff -w`), so a realigned Markdown table counts only its separator row. It reports three outcomes: within target, over target, over cap.
- `open-pr`: over target means the PR's Risks says why the slice is still one concern; only over cap (or more than one spec) stops and asks.
- The bootstrap prompt (`docs/harness-bootstrap-prompt.md`) teaches the signs and the target/cap pair; version 2.3.

**Out:** (each item says where it goes instead)

- A line floor (fail a slice under N lines) → not added; "too small" is a sign the reviewer judges, not a number.
- `retro-collect`'s `Core lines` column → unchanged. It uses GitHub's per-file stats, which cannot ignore whitespace, so it may read higher than `slice:size`.
- Changing `Acceptance criteria per slice` (5) → unchanged.
- Copying this into job-alerts or Portfolio → each picks it up when it next syncs from the template.
- Re-measuring merged PRs → vertical-slices AC-12 stays recorded as failed.

## Behaviour

**Size signs.** `docs/specs/README.md` lists these under `### Size signs`, with these names. A slice is planned, built and reviewed against them; one that shows a sign is split or merged, or the plan or PR says why it stays.

Too big:

- **Two intents:** the slice ships two behaviours with different rules (for example create and update). Check: its `What ships` needs "and" to join two things a user would ask for separately.
- **Wide context:** understanding the slice means reading unrelated areas. Check: it changes more than 4 source files outside tests and docs, or files in two unrelated areas.
- **Generic helper inside the slice:** the slice builds a general utility that other slices would want. Check: move it to a domain module or a shared package, in its own slice.
- **Heavy test setup:** a test needs more than 3 fakes of external dependencies (database, network, a service) at once.

Too small:

- **Pass-through:** the slice adds code that only forwards to a shared module, with no rule or criterion of its own. Merge it into the slice that uses it.
- **Copied boilerplate:** the same validation or mapping is repeated across several small files. Group it.

**Target and cap.**

- `checkSpecSlices()` keeps failing a slice whose `Est. core lines` is over `Core lines per slice` (the target): plan to the target.
- A built slice may land between target and cap. Over the cap it is split, unless the human approves it.
- Both values are read from `AGENTS.md` Limits. A missing cap row makes `slice:size` exit 2.

**Core lines.** Additions plus deletions in `git diff -w --numstat` from the merge base, excluding lockfiles and `test/fixtures/` files, plus every line of untracked core files (as today). The reviewer measures the same way: `git diff -w --numstat <base>...HEAD`.

**`pnpm slice:size [--base <ref>]`** prints one line and exits:

| Case                                  | stdout                                                                            | Exit |
| ------------------------------------- | --------------------------------------------------------------------------------- | ---- |
| ≤ target, ≤ 1 spec                    | `slice-size: <n> core lines (target <t>, cap <c>), specs touched: <list or none>` | 0    |
| > target, ≤ cap, ≤ 1 spec             | same line, then ` — over target: say why it is one slice under Risks`             | 0    |
| > cap, or > 1 spec                    | same line, then ` — over cap` and/or ` — more than one spec`                      | 1    |
| git fails, or a Limits row is missing | nothing; one `slice-size:` line on stderr                                         | 2    |

## Acceptance criteria

- **AC-1:** Given a temp git repo (made with `cleanEnv()`) whose only change realigns a 20-row Markdown table (cell padding and the separator row), when `slice-size.mjs --base <base>` runs, then it counts 2 core lines (the separator row, removed and added) and exits 0. A 50-line source change plus the same realignment counts 52. — `packages/harness/test/slice-size.test.ts`
- **AC-2:** Given a temp repo and `AGENTS.md` Limits with target 400 and cap 600, when `slice-size.mjs` runs, then a 300-line change prints `slice-size: 300 core lines (target 400, cap 600), specs touched: none` and exits 0; a 450-line change prints the same shape with ` — over target: say why it is one slice under Risks` and exits 0; a 650-line change ends with ` — over cap` and exits 1; changes to two spec files exit 1 naming both; a Limits table without the cap row prints one `slice-size:` line on stderr and exits 2. — `slice-size.test.ts`
- **AC-3:** Given `AGENTS.md`, when the test reads it, then Limits has `Core lines per slice` = `400` and `Core lines per slice, hard cap` = `600`, both set in `scripts/slice-size.mjs`, and vertical-slices AC-4 still passes. — `packages/harness/test/slice-sizing.test.ts`
- **AC-4:** Given `docs/specs/README.md`, when the test reads Slice rules, then a `### Size signs` section lists the four too-big signs (Two intents, Wide context, Generic helper inside the slice, Heavy test setup) and the two too-small signs (Pass-through, Copied boilerplate) by name, and says the target is for planning and the cap is the stop. `write-spec` step 7 checks the signs. — `slice-sizing.test.ts`
- **AC-5:** Given `planner.md` and `reviewer.md`, when the test reads them, then the planner's `### Slice` report template has a `Size signs:` line, and the planner Steps check each slice against the signs. The reviewer Steps name the size signs, report any found under Should fix, measure with `git diff -w --numstat`, and report core lines over the cap under Should fix. — `slice-sizing.test.ts`
- **AC-6:** Given `open-pr`, when the test reads step 1 and Stop and report if, then over target means the PR's Risks says why the slice is one concern, with no stop; over cap or more than one spec stops and asks the human. — `slice-sizing.test.ts`
- **AC-7:** Given `docs/harness-bootstrap-prompt.md`, when the test reads it, then it names the size signs and a target with a hard cap, and the version line says 2.3. — `slice-sizing.test.ts`

## Slices

| #   | ACs              | What ships                                                                                                                                                 | Est. core lines |
| --- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3 | Walking skeleton: `pnpm slice:size` ignores formatting churn and reports target and cap; the cap row in Limits. Includes this spec (~120 lines).           | 360             |
| 2   | AC-4, AC-5       | Shape checks: the size signs in Slice rules, `write-spec`, the planner's `Size signs:` line, the reviewer's checks, and `implement-spec`'s budget wording. | 200             |
| 3   | AC-6, AC-7       | PR gate and teaching: `open-pr`'s over-target and over-cap handling, bootstrap prompt v2.3. Built after the merge-main thread's `open-pr` edits merge.     | 150             |

## Open questions

Each has a default answer that applies if nobody answers.

- Target and cap values? → default: target 400, cap 600 (the top of the 150–600 range for a multi-file slice). Options: 300 / 500; 400 / 600; keep one hard 400.
- What happens between target and cap? → default: no stop; `open-pr` writes why under Risks and the reviewer checks the signs. Option: stop and ask, as today.
- Ignore whitespace-only changes? → default: yes, `git diff -w`. A realigned table still counts its separator row. Option: count everything, as today.
- A line floor for "too small"? → default: no; the reviewer judges the too-small signs. Option: warn under 50 lines.
- The file-count hint in Wide context? → default: more than 4 source files outside tests and docs (the 2–4 file range for a feature slice). Option: no number, judgement only.

## Decisions

Product-owner decisions, dated.

- 2026-12-16: approved with every default: target 400 and hard cap 600; no stop between target and cap, the PR's Risks says why; whitespace-only changes ignored (`git diff -w`); no line floor; Wide context hint is more than 4 source files outside tests and docs.
- 2026-12-17 (slice 1 plan): vertical-slices AC-7's 450-line case (exit 1) becomes a 650-line case (exit 1 over cap); a 450-line change now exits 0 over target. AC-7's wording is left as it is. `slice:size` prints every suffix that applies (` — over cap` or ` — over target: …`, then ` — more than one spec`).
- 2026-12-17 (slice 3 plan): vertical-slices AC-11's test accepts prompt version 2.2 or later; its AC text is unchanged. This is recorded here, not under vertical-slices Decisions, so the PR touches one spec. The PR template and `open-pr` get a `Slice size:` line under Risks.

## Dependencies

- vertical-slices (the budget, `slice:size`, the planner and reviewer steps it changes). Its AC-7 case "a 450-line change exits 1" becomes "a 650-line change exits 1" in slice 1; that is recorded under this spec's Decisions, so slice 1 touches one spec.
- The merge-main thread is editing `open-pr` and the review gate now; slice 3 waits for it to merge.
