---
spec: docs/specs/review-verdicts.md
---

# review-verdicts: handoff

## Plan

Slice 1: approved 2026-12-25 by Sam. Slices 2 and 4: see their plan below. Slice 3: planned and reviewed 2026-12-26 by its building session.

### Order

1. **Spec PR first:** the spec, its index row and `docs/handoffs/review-verdicts.md` with this plan. With them inside the slice, the PR would go over the 600-line cap.
2. **Slice PR**, about 430 to 480 core lines (target 400, cap 600). Reason to keep it whole: the script does nothing until `open-pr` calls it, and the other edits are a few lines each.

### What gets built

- `.github/security-paths.txt`: the six groups from the spec, all active.
- `scripts/security-paths.mjs`: reads the list and matches paths. The only place that knows the matching rules; slice 2 reuses it.
- `scripts/review-verdicts.mjs`, run as `pnpm review:verdicts [--base <ref>]`: the diff from the merge base to `HEAD`, with the patterns of base and branch joined.
- `open-pr` steps 7 and 11: after merging main and before the push, run the command, then /security-review when required. HIGH and MEDIUM findings stop the push; only the human accepts one. After a later fix, it runs again only if a sensitive path changed since the last security-reviewed commit.
- PR template and `open-pr` body: a `Security review:` line.
- `reviewer`: a missing rate limit on a public, email-sending or sign-in route is blocking, and so is a per-IP limit on single IPv6 addresses.
- `add-package`, `README.md`, `AGENTS.md`, `.claude/rules/pr.md`, `packages/harness/AGENTS.md`, `docs/setup.md`: point at the list or the step.

### Tests

All in `packages/harness/test/review-verdicts.test.ts`, written first.

| AC   | Proof                                                                                                                                      |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| AC-1 | Temp git repo: listed path, rename out of a listed path, other files, Markdown and tests                                                   |
| AC-2 | Temp git repo: a removed pattern still counts; missing list, comments only and unknown base exit 2                                         |
| AC-3 | The repo's own list against the spec's sample paths, plus the two added below                                                              |
| AC-4 | Reads the skills, template, reviewer and README                                                                                            |
| AC-5 | Live, after merge: a scratch branch with an unsafe workflow. The agent starts at `open-pr` step 7, so the `reviewer` doesn't stop it first |

### Builder notes

- Node's `matchesGlob` doesn't match names that start with a dot under `**`: `app/api/.well-known/route.ts` misses `**/api/**` (checked on Node 22.24). Handle it in `scripts/security-paths.mjs`.
- `checkSkills()` reads backticked text with a slash as a file path. Write /security-review and origin/HEAD without backticks in `SKILL.md` files.
- Don't renumber `open-pr` steps: tests and docs name 7, 11 and 13.
- A list missing on the base is fine (this slice's own PR); missing or empty on `HEAD` exits 2.

### Not proven until AC-5

That an agent can start /security-review itself, in a local session and in a project thread.

## Plan: slices 2 and 4

Reviewed 2026-12-26 by the main session. Each starts from the template's merged diffs. Two PRs, because together they pass the 600-line cap.

- Slice 2: template PRs 94 and 102. Tests, `scripts/pr-verdicts.mjs`, `--check`, the workflow, the "newer success" rule in `scripts/pr-queue.mjs`, `open-pr` and the PR template.
- Slice 4: template PR 103. AC-14 tests, `checkReasons()` in `scripts/pr-queue.mjs` and the rule in `.claude/rules/pr.md`.

## Plan: slice 3

Starts from template PR 96. Nothing changes the approved spec.

- `ai-review.yml`: `--json-schema` with one `verdict` (`pass`, `blocked`, `partial`), an `id` on the Review step, and a last step that reads the output only through `env` and fails unless it is `pass`.
- `reviewer.md`, In CI: when to return each verdict. `blocked` wins over `partial`.
- `scripts/pr-verdicts.mjs` stays: it already counts a second verdict line in any Markdown. The template's 11 test cases for that come along.
- Tests first, in `packages/harness/test/review-verdicts.test.ts`. AC-13 is live, after merge.

## Slices

| #   | State  | Branch                         | PR  |
| --- | ------ | ------------------------------ | --- |
| 1   | merged | in the template copy           |     |
| 2   | merged | `claude/project-thread-st6192` | #12 |
| 3   | merged | `claude/project-thread-3hwlwy` | #15 |
| 4   | merged | `claude/project-thread-st6192` | #13 |

## Next session

No slice is left to build. Two live checks remain, AC-5 and AC-13 (`docs/setup.md`, Pending live procedures).

Start line: `Run the AC-13 live check of docs/specs/review-verdicts.md`, in a new session from latest main.

Read: AC-13 in the spec, `.github/workflows/ai-review.yml` and the CI AI reviewer row in `docs/setup.md`. A human turns the reviewer on and adds the label. Then record the result in the spec and `docs/setup.md`. The spec becomes `implemented` once AC-5 is recorded too.

Parser fix, 2026-12-26 (template PR 118, #31): `scripts/pr-verdicts.mjs` is again the same file as the template's. Placeholders are refused only where the template puts them, a struck-through verdict line counts, and a value that starts with `<` is a placeholder.

Second parser fix, 2026-12-27 (template PR 120, #53). The file is still the same as the template's:

- Quotes, list items and paragraphs are followed as Markdown does, so an unclosed `<!--` no longer hides lines that GitHub shows, except in the known gaps. This closes the gap with a comment in a quote inside a list item.
- A placeholder in quotes or Markdown (`` `NAME` ``) is refused.
- A second verdict line with marks inside a word (`Secur**ity** review:`) counts.

Third parser fix, 2026-12-27 (template PR 130, #60). The file is still the same as the template's:

- A fence or heading inside an HTML block (`<details>`, `<div>`) is read as text, and a comment mark inside a tag opens no comment.
- An empty bullet ends at a blank line, so an indented comment mark or fence after it no longer hides a second verdict line.

Fourth parser fix, 2026-12-27 (template PR 133, #63):

- A comment also ends at `--!>`, as in HTML, so a contradicting line after it counts.
- A comment that outlives its HTML block or list item, or a tag with an unclosed quote, stays open as on GitHub. Verdict lines after it no longer pass.
- A name with `<?x?>`, `<!X>` or CDATA inside it counts. A `<!--` that is escaped or in a tag's title hides nothing.
- Only a tag that Markdown accepts can hold a comment mark or a backtick (`TAG`). This was our own fix; the template has it since its PR 135.

Fifth parser fix, 2026-12-27 (template PR 135). The file is again the same as the template's:

- The template's version of `TAG` replaces ours.
- A backtick inside a comment opens no code after it, and a comment that ends in `--->` counts as text.
- A `<!--` inside inline `<? ?>`, `<!X >` or CDATA hides nothing. A backtick in a link in angle brackets, or an escaped one before code, opens no code.

Known gaps, each needing unusual input, are under Risks in template PR 135. Don't chase them in a port.

Lessons:

- `AGENTS.md` has 199 lines and a test allows fewer than 200: the next added line needs one removed.
- The template's AC-13 passed on 2026-12-25 with the same `--allowedTools`: no `StructuredOutput` entry is needed.
- The In CI rules in `reviewer.md` load from the base branch, so AC-13 only means something after the merge.
- After a re-check with `--base` says "not needed", the PR line keeps its earlier verdict. Slice 2's check uses the whole branch, so it accepts that.
- An agent in a project thread can start /security-review itself (seen while building slice 1, Claude Code 2.1.358).
