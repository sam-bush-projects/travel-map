---
status: implemented # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
---

# refactor-step: clean up the code once the tests pass, before the review

## Problem

The build order has red (`test-writer`) and green (`implementer`), but no refactor step. The `implementer` stops when `pnpm check` passes, and the `reviewer` only reads. Repeated code, needless complexity and wasted work therefore reach the pull request. Ported from the template's `refactor-step` spec (`sam-bush-projects/ai-bootstrap` PRs 93, 95 and 100), where both slices are built and in use.

## Scope

**In:**

- A fifth build agent, `refactorer`, run by `implement-spec` once per slice, after the `implementer` and before the `reviewer`.
- Its rows in `docs/models.md` and the `AGENTS.md` Limits table.
- The template's later fix: agents read a slice's uncommitted work without the changes that only main has.
- A check that the refactor changed no test, fixture or spec, and a way to undo it (slice 2).
- A `Refactor:` line in the PR body, so a retro can judge whether the step pays off (slice 2).

**Out:** (each item says where it goes instead)

- Finding bugs → the `reviewer`. Finding security problems → the security review step (`review-verdicts`).
- Cleaning up code the slice did not change → its own spec and PR. The `refactorer` reports it as a follow-up.
- Refactoring tests → not planned. The tests are the proof that behaviour did not change.
- `docs/harness-bootstrap-prompt.md` → stays in the template. Here it is only a record of the prompt the harness was built from.
- Who approves the plan → the template's PR 99, ported on its own. This spec leaves that rule as it is.

## Behaviour

### Order

`planner` → `test-writer` → `implementer` → **`refactorer`** → `reviewer`. The review comes last, so it covers the code that is pushed.

### The `refactorer`

- **Gets** the spec path, the slice and the base ref. It gets no plan and no `implementer` report, so it reads the code fresh.
- **Runs** on Sonnet, medium effort, with at most 30 turns.
- **Starts** only when `pnpm check` passes. If it does not, it changes nothing and reports that.
- **Reads** the slice with `git diff --merge-base <base>`, plus untracked files. The `reviewer` uses the same command for uncommitted work. A plain `git diff <base>` also shows main's newer changes, reversed, as if they were part of the slice.
- **Looks for** four things in the slice's diff:
  - reuse: new code that repeats a helper the repo already has;
  - simplification: dead code, copy-paste, deep nesting, state that can be derived;
  - efficiency: repeated work or repeated reads, slow work on a path that runs often, such as the map's draw loop;
  - level: a special case where a small change to the underlying code is simpler.
- **Changes** only source files already in the slice's diff, one change at a time, and runs the affected package's tests after each. A change that turns a test red is undone, not patched. It ends with `pnpm check`.
- **Keeps behaviour the same:** outputs, error messages, exit codes, exported names and the order of side effects.
- **Never** edits tests, fixtures, specs or acceptance criteria, adds a dependency, or commits.
- **May change nothing.** "Nothing to change" is a good result. A change needs a named cost that it removes, not a matter of taste.

### In `implement-spec`

- The step runs once per slice, and not again after review fixes, so the review rounds stay at 2.
- It is skipped when the slice changes no source file. The session says so.
- If the agent hits `maxTurns`, `pnpm check` fails, or a protected file or a file outside the slice changed, the session undoes the refactor and goes on to the review with the `implementer`'s code. A failed refactor never blocks a slice.
- In slice 1 the session copies the slice's files to `$TMPDIR` before the step and puts them back to undo it. Slice 2 replaces the copy with `pnpm refactor:check`.

### `pnpm refactor:check` (slice 2)

`scripts/refactor-check.mjs`, Node built-ins only:

- `--start` prints the hash of the working tree, untracked files included. It uses `snapshotTree()` from `.claude/hooks/review-record.mjs`, which leaves the index and the files alone.
- `<tree>` compares that snapshot with the working tree now:
  - no protected file changed: prints `refactor-check: <n> files changed, +<a> -<d>` and exits 0;
  - a test file, a file under `test/` or `docs/specs/`, or a dependency manifest changed: prints `refactor-check: protected file changed: <path>` for each and exits 1;
  - a bad or missing hash, or a git error: prints `refactor-check: <message>` and exits 2.
- `--undo <tree>` puts the working tree back to that snapshot: changed and deleted files are restored, and files added since are removed. It prints `refactor-check: restored <n> files`.

### PR body (slice 2)

One line under Commands run: `Refactor: <n> changes`, `Refactor: nothing to change`, `Refactor: undone (<reason>)` or `Refactor: skipped (no source changed)`.

## Acceptance criteria

The numbers match the template's spec.

- **AC-1:** Given `.claude/agents/`, when `checkAgents()` and `checkModels()` run, then both return no errors with `refactorer.md` present, with the tools Read, Grep, Glob, Edit, Write and Bash, `maxTurns: 30` equal to its Limits row, and a Sonnet, medium row in `docs/models.md`; without `refactorer.md`, `checkAgents()` returns `refactorer.md: missing from <dir>`. — `packages/harness/test/refactor-step.test.ts`
- **AC-2:** Given `refactorer.md`, then its Inputs name the spec path, the slice and the base ref and say it gets no plan; its Steps name reuse, simplification, efficiency and level, start from a passing `pnpm check`, and undo a change that turns a test red; its Never section forbids editing tests, fixtures, specs and acceptance criteria, changing behaviour, adding a dependency and touching files outside the slice's diff; and both it and `reviewer.md` read uncommitted work with `git diff --merge-base <base>`. — same file
- **AC-3:** Given `implement-spec` and the `AGENTS.md` Subagents section, then both name the five agents in the order in Behaviour; `implement-spec` runs the `refactorer` once per slice, skips it when no source changed, and goes on to the review when the refactor fails. — same file
- **AC-4:** Given a temp repo with uncommitted and untracked files, when `--start` runs, then it prints a tree hash and `git status` is unchanged; after a source edit, `<tree>` prints `refactor-check: 1 files changed, +<a> -<d>` and exits 0. — `packages/harness/test/refactor-check.test.ts`
- **AC-5:** Given the same repo, when a test file, a fixture, a spec or a `package.json` is changed, added or deleted after `--start`, then `<tree>` prints a `protected file changed` line for each and exits 1; with an unknown hash, or outside a git repo, it exits 2. — same file
- **AC-6:** Given a source file changed, one deleted and one added after `--start`, when `--undo <tree>` runs, then the working tree's hash equals `<tree>` again, and work that was uncommitted before `--start` is still there. — same file
- **AC-7:** Given `implement-spec`, `open-pr` and the PR template, then `implement-spec` runs `pnpm refactor:check` before and after the `refactorer` and `--undo` when it fails, and the other two have the `Refactor:` line under Commands run. — `packages/harness/test/refactor-step.test.ts`
- **AC-8 (live procedure):** Given slice 1 is merged, when the next slice in this repo is built with `/implement-spec`, then the `refactorer` runs between the `implementer` and the `reviewer`, `pnpm check` passes after it, and the review covers the refactored code. The session records the changes it made here. — results recorded below after merge.

## Slices

| #   | ACs                    | What ships                                                                                                            | Est. core lines |
| --- | ---------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-8 | Walking skeleton: the `refactorer` agent, its place in `implement-spec` and `AGENTS.md`, its model and Limits rows.   | 380             |
| 2   | AC-4, AC-5, AC-6, AC-7 | `pnpm refactor:check` proves that tests stayed the same and undoes a failed refactor; the `Refactor:` line in the PR. | 330             |

Slice 1 ports template PRs 93 and 100. Slice 2 ports PR 95, in its own thread.

## Open questions

- May slice 1 port two template PRs in one PR? `port-template` says one each, but PR 100 only fixes PR 93, so porting 93 alone would ship a known bug. → default: yes, for this pair only.
- May the `subagents` AC-1 test go from four agents to five? → default: yes. It is recorded here, not in `subagents.md`, because a PR may touch only one spec.
- Which model runs the `refactorer`? → default: Sonnet, medium, as in the template. The tests catch most broken behaviour and the Opus `reviewer` reads the result.

## Decisions

Product-owner decisions, dated.

- 2026-12-26: Sam approved the spec for both slices with every default: template PRs 93 and 100 ship in one PR, the `subagents` AC-1 test goes from four agents to five, and the `refactorer` runs on Sonnet, medium.
- 2027-01-02 (`light-route`): a slice marked `light` has no `refactorer` run. The main session uses `pnpm refactor:check` to show that its tests didn't change while it wrote the code. See `docs/specs/light-route.md`.

## Dependencies

- `subagents`, `skills`, `model-selection`, `pre-push-review` and `session-per-slice`: all merged.
- `AGENTS.md` is 17,855 of 18,000 bytes and at its line limit. Slice 1 shortens the Status section to make room and removes no rule.

## Live procedure results

- **AC-8, 2026-12-26: passed**, in a cloud thread on main at `d17c1b9`, building slice 2 with the `implement-spec` steps (slice 1 merged as PR 8).
  - **Order:** `test-writer`, `implementer`, `refactorer`, then `reviewer` on the code the `refactorer` left. The review verdict is in slice 2's PR.
  - **Changes it made:** none. The script came from the template, where a `refactorer` had already cleaned it up.
  - **Checks after it:** `pnpm refactor:check <tree>` printed `refactor-check: 0 files changed, +0 -0` and exited 0, `git status --short -uall` was unchanged, and `pnpm check` passed.
  - **Follow-up it reported:** `review-record.mjs`, `review-gate.mjs` and `refactor-check.mjs` could share one git helper. Not changed here.
