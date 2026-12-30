---
name: write-spec
description: Drafts a spec from the template and gets a human to approve it. Use when a human asks for a feature, fix or harness layer that has no approved spec in docs/specs/.
---

# write-spec

Every change starts as a spec. You draft it; a human approves it. Nothing is built until the spec says `status: approved`.

## Read first

- `docs/specs/README.md`: workflow, acceptance criteria rules, status values, the index.
- `docs/specs/_template.md`: the sections every spec has.
- `AGENTS.md` (in context): Conventions, Definition of done, Boundaries, and the golden slice (Golden slice): the file structure a new feature's first slice copies.
- `docs/harness-plan.md` when the spec is a harness layer: the layer row and the product owner's decisions.
- `docs/evidence.md`: basis labels, sources and the options table for open questions.
- `docs/testing.md`: test tiers, so each criterion names a test file at the lowest tier that proves it.
- Two or three existing specs in `docs/specs/`, for tone and size.
- The `AGENTS.md` of each package the spec will name, if it has one: lessons kept there are otherwise first seen after approval.

## Steps

1. Check that no spec already covers the request: read the index in `docs/specs/README.md`. If one exists and is `draft`, continue it. If it is `approved` or `implemented`, ask the human whether to change it or write a new one. Then look for a brief on the topic in `docs/briefs/`: use it only when it says `status: agreed`, and don't ask again what it settles. With no agreed brief, work from the request unless it is a new idea.
   - A new idea is something that doesn't exist yet, such as a new app, feature or harness layer, that no agreed brief, spec or dated decision describes.
   - These are not new ideas: a fix, a change to something an existing spec covers, a template port, or a lesson from a retro.
   - When you can't tell, treat the request as a new idea.
   - For a new idea, say in one line that you start with a few questions, then run `grill-me` before you create the spec file.
   - When the brief is agreed, carry on from it here; the spec's PR holds the brief too.
   - Only the person can skip the interview, by saying so. After a skip, work from the request, and each guess you make becomes an open question.
2. Pick a kebab-case slug. It becomes the file name and the test `describe('<slug>')`.
3. Copy the template:

   ```sh
   cp docs/specs/_template.md docs/specs/<slug>.md
   ```

4. Fill in the frontmatter: `status: draft`, the phase, the packages it touches, and `evidence-date` (the day you read the sources).
5. If the feature uses an outside service or site, read its terms and limits first, and design within them: one approved criterion saved results that the service's terms ban saving. Write **Problem** (two or three sentences, for whom), **Scope** (In, and Out with where each item goes instead) and **Behaviour** (inputs, outputs, errors, seen from outside).
6. Write the **Acceptance criteria**:
   - number them AC-1, AC-2, …; never renumber;
   - each is Given / When / Then with an observable value (exit code, output line, file);
   - cover failure paths, not only the happy path;
   - each names the test file that proves it;
   - a criterion only a human or a live system can check is a **live procedure**: give the exact commands and the expected output.
7. Group the criteria into **Slices** (the Slices table, Slice rules in `docs/specs/README.md`):
   - every criterion that is not struck through goes in exactly one slice;
   - slice 1 is the walking skeleton: the thinnest end-to-end path; its What ships starts with `Walking skeleton:`;
   - check each slice against the size signs in `docs/specs/README.md`, then split or merge it, or say in its Slices row why it stays;
   - each slice stays within the target (`Core lines per slice`) and `Acceptance criteria per slice` in `AGENTS.md` Limits; split one that doesn't. The estimate includes tests, because `pnpm slice:size` counts them: expect the tests to be as long as the source or longer.
8. Write **Open questions**, each with a default that applies if nobody answers, and under each the options table from `docs/evidence.md`. Write **Dependencies**. From an agreed brief, copy its decisions under **Decisions**, turn each of its assumptions into an open question with its default, and link the brief under **Dependencies**.
9. Add a row to the index in `docs/specs/README.md` with status `draft`, in slug order, on one line with single spaces around cells and no padding.
10. Run `pnpm format`, then `pnpm check`. The spec index test fails if the row and the file disagree, or the row is out of slug order or padded; the slice check fails on a bad Slices table.
11. Ask the human to approve. Show:
    - the spec path and a one-paragraph summary;
    - the Slices table, so the human approves the slice order and slice 1;
    - each open question with its options table (`docs/evidence.md`) and your recommended default; when the recommended option is `judgment` only, say `No data, guide or survey behind this; it is judgment.`
    - any human-only step the spec needs (a secret, a label, a repository setting), with the exact commands the human will run.
12. When the human approves, set `status: approved`, write their answers under **Decisions** with today's date (YYYY-MM-DD), update the index row, and run `pnpm check` again.
13. If the human asks for changes, edit the spec, keep it `draft`, and ask again.

## Never

- Never set `status: approved` without the human's explicit approval in this conversation.
- Never write tests or code for the spec. That is `implement-spec`, after approval.
- Never renumber or delete an acceptance criterion. Strike a dropped one through.
- Never put secrets, tokens or real credentials in a spec, not even as examples.
- Never leave an open question without a default.

## Stop and report if

- The request contradicts `AGENTS.md`, `docs/harness-plan.md` or another approved spec. Name both and ask which wins.
- A criterion cannot be proved by any test tier and cannot be written as a live procedure.
- The request is really two changes. Propose two specs.
- A slice is over budget and cannot be split into smaller end-to-end slices. Show it and ask.
- `pnpm check` fails for a reason unrelated to the spec.

## Report

Tell the human, in this order:

- the spec path and its status (`draft`, waiting for approval; or `approved` with the decision date);
- the acceptance criteria, one line each;
- the Slices table;
- the open questions, each with its options table and the recommended default, and `No data, guide or survey behind this; it is judgment.` when the recommended option is `judgment` only;
- human-only steps, each with the exact commands to run;
- the last line of `pnpm check`.
