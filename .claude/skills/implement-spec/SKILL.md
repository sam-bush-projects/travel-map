---
name: implement-spec
description: "Builds an approved spec one slice at a time: with the five subagents in order, or, for a slice marked light, in the main session with one reviewer. Use when a spec in docs/specs/ has status approved and the human asks to build it."
---

# implement-spec

You are the main session. You run the subagents in `.claude/agents/` one after another, pass each the right inputs, and check their claims yourself. Subagents never start subagents.

## Read first

- The spec. Its frontmatter must say `status: approved`.
- `AGENTS.md` (in context): Subagents, Limits, Definition of done, Boundaries.
- `docs/specs/subagents.md` and, for the `refactorer`, `docs/specs/refactor-step.md`: what each agent gets and returns.
- The agent files: `.claude/agents/planner.md`, `.claude/agents/test-writer.md`, `.claude/agents/implementer.md`, `.claude/agents/refactorer.md`, `.claude/agents/reviewer.md`.

## Steps

1. Check the spec says `status: approved`. Fetch the base ref, so the reviewer diffs against current main:

   ```sh
   git fetch origin main
   ```

   Then check that nobody else is building this slice. If an open PR has the same `Spec:` and `Slice:` lines, stop and report it, unless it is the branch you are resuming (job-alerts #47 and #48 were the same slice, built twice). A full 100 lines means there are more: read `&page=2` and on.

   ```sh
   gh api 'repos/{owner}/{repo}/pulls?state=open&per_page=100' --jq '.[] | [.number, .head.ref, .title, ((.body // "") | split("\n") | map(select(test("^(Spec|Slice): "))) | join(" "))] | @tsv'
   ```

   Then read the slice's `Route` cell in the spec's Slices table. `light`: follow Light route below. `full`, empty or no such column: go on with step 2.

2. Look for `docs/handoffs/<slug>.md`. With no handoff, or one whose Plan says `No plan yet`, run `planner` with the spec path. It returns a plan with an AC → test map, the files in order, and questions.
3. **Review the plan yourself** as the main session; don't wait for the human. Check that every criterion of each slice has a test, the files stay within the spec's scope, each slice is within budget, and no rule in `AGENTS.md` is broken. Answer the plan's questions yourself, with the spec's defaults first. Ask the human only if the plan has to change the approved spec or break a rule. When you ask, show the options in the table from `docs/evidence.md`; when the recommended option is `judgment` only, say `No data, guide or survey behind this; it is judgment.` Write `docs/handoffs/<slug>.md` from `docs/handoffs/_template.md`: the reviewed plan and your answers under Plan, every slice `not started`. If the handoff exists with `No plan yet`, fill in its Plan and keep its slice rows. Later agents read the plan from that file, not from a retelling.
   With a handoff that has a plan, read it instead of steps 2 and 3. Build the first slice that is `not started`, with the plan from the file and no new approval. If the slice needs something the plan doesn't cover, update the plan and check it the same way.
4. A session builds exactly one slice. For each slice, a new session runs steps 5 to 14 once, then ends. Give each agent the slice: its number and its criteria from the spec's Slices table.
5. Run `test-writer` with the spec path, the slice and the reviewed plan. It writes failing `AC-n:` tests for that slice's criteria and shows why each fails.
6. Re-run the new tests yourself and confirm they fail for the reason the report gives (a missing module or a missing file, not a typo in the test).
7. Run `implementer` with the spec path, the slice, the reviewed plan and the test report. It changes source and docs until `pnpm check` passes. It never edits tests, fixtures or criteria.
8. Run `refactorer` once per slice, with **only** the spec path, the slice and the base ref (for a stacked slice, the previous slice's branch). Skip it when no source file changed (docs or configuration text only), and say so. Do not run it again after review fixes.
   - Before it, run `pnpm refactor:check --start` and keep the tree hash it prints. Save the output of `git status --short -uall` too (`-uall` lists each file in a new folder).
   - After it, run `pnpm refactor:check <tree>` (tests, fixtures, specs and manifests must be unchanged) and `pnpm check` yourself. Compare `git status --short -uall` with the saved output: the script does not detect a change to a file outside the slice.
   - If either command fails (a protected file changed, or the check is red), a file outside the slice changed, or the agent hit its maxTurns, run `pnpm refactor:check --undo <tree>` to undo the refactor, run `pnpm check` again, and go on to the review.
   - `--undo` exits 2 when it can't write a file, as under `.claude/`, which Bash can't change. Restore each file it names with the Write tool (`git show <tree>:<path>` prints its content), then run `--undo` again to confirm. A file the refactor added there can't be deleted: leave it out of the commit and tell the human.
9. Update the handoff first, so the review covers it: set the slice's row to `in review` with its branch, and write `Next session` (the start line `Build slice <n> of docs/specs/<slug>.md` for the next slice, in a new session from latest main, what to read, and what you learned), with its `Now:` line: branch, uncommitted files, last `pnpm check` result, next action, and any open follow-up it already named. After the last slice, the next action is the one that closes the spec: mark this slice merged, record the live procedures, set the spec to `implemented`, then move the handoff's lessons and follow-ups and delete it (`docs/specs/README.md` step 6).
   Then run `reviewer` with **only** the spec path and the base ref (for example `docs/specs/<slug>.md` and origin/main). Never pass it a summary, the plan, the test report, the refactor report or your reasoning.
10. Blocking findings about code or docs go back to `implementer`; test gaps go to `test-writer`. Then run `reviewer` again, again with only the spec path and the base ref. After 2 review rounds that still have blocking findings, stop and ask the human. On the light route you fix them yourself.
11. When an agent hits its maxTurns (see Limits in `AGENTS.md`), its output is partial. Tell the human what is done and ask before going on. The `refactorer` is the exception: step 8 says to undo it and go on.
12. Verify it yourself. A report is a claim, not proof:

    ```sh
    pnpm check
    git status
    git diff
    ```

    Read the whole diff. Check that no test, fixture or spec was edited after the test-writer's run, by the `implementer` or the `refactorer`, every criterion of the slice has its `AC-n:` test (`grep -rn "AC-n:" packages`), and the docs the change affects are updated. On the light route: after its step 3, except a correction named under Risks.

13. Commit the slice through `open-pr`, without asking: the approved spec covers it. Run `open-pr` step 1. The step 9 review counts as `open-pr` step 2 only if nothing changed since its last round, the handoff included; otherwise run the `reviewer` again. Then commit it on a slice branch, never on `main`: for the first slice, get a branch with `open-pr` step 3; for a stacked slice, check out the previous slice's branch named in the handoff's Slices table. Then follow `open-pr` steps 4 to 6 (stage by name, with the handoff, commit, check the commit). For a light slice, first repeat Light route step 6.
14. Then open this slice's PR, without asking: follow `open-pr` from step 7. Tell the human the start line and end the session. The next slice starts in a new session.
15. If the spec has a live-procedure criterion, note it for the human: it is run and recorded after merge.

## Light route

For a slice whose `Route` cell says `light`. The spec is the plan, and you run only the `reviewer`.

1. Do step 1 above: approved spec, fresh main, nobody else building the slice.
2. Make any edit under `docs/specs/` the slice needs now, because step 5 protects that folder. Write the failing `AC-n:` tests, and confirm each fails for the right reason.
3. Run `pnpm refactor:check --start` and keep the hash.
4. Write the code and docs until `pnpm check` passes.
5. Run `pnpm refactor:check <tree>`. It exits 1 if a test, fixture, spec or package file changed after step 3. You may correct a test that was wrong: say which and why under the PR's Risks, then go back to step 3.
6. Run `pnpm slice:size --light` (for a stacked slice, add `--base <parent branch>`). Exit 1: see below. Exit 2: stop and report its line.
7. Go on with step 9 above: the handoff, the `reviewer` with only the spec path and the base ref, the diff, `open-pr`. Always write or update the handoff; with no plan yet, its Plan says `No plan yet`. Fix blocking findings yourself, within the same 2 review rounds. Run step 6 again after the last edit before the commit.

If step 6 exits 1, or you or the `reviewer` find that a condition no longer holds, the slice goes on with the full route:

- First set its `Route` cell to `full`. That needs no approval: it is the stricter route.
- With no code written yet, go on from the `planner` (step 2). Otherwise go on from the `refactorer` (step 8), then the `reviewer`.
- Count the review rounds for the slice as a whole: they don't start again.
- Never the other way: a `full` slice never becomes `light` without the human.

## Never

- Never start on a spec that is not `approved`. On the full route, never start before you have reviewed the plan; a slice that switched from light after code was written has none.
- Never give `reviewer` anything but the spec path and the base ref.
- Never run more than 2 review rounds with blocking findings without asking the human.
- Never edit a test to make it pass, and never let `implementer` or `refactorer` do it. On the full route you don't edit tests at all; a slice that switched from light keeps the ones you wrote. On the light route you write them, and correct a wrong one only as its step 5 says.
- Never switch a `full` slice to `light` without the human.
- Never tell the human the work is done before you ran `pnpm check` and read the diff.
- Never commit, push or open a PR for work that neither the approved spec nor the human's ask covers.
- Never start a second slice in the same session, even if the context seems to have room. If it is summarized mid-slice, finish the step, write the handoff and end the session.
- Never commit, push or open a PR by any route but `open-pr`.

## Stop and report if

- The spec is not `approved`, or the plan has to change the approved spec or break a rule.
- Another open PR already builds this slice (step 1).
- `test-writer` or `implementer` reports a test that looks wrong. Show the test and the criterion to the human.
- A change is needed outside the spec's scope.
- Blocking findings remain after 2 review rounds.
- An agent other than the `refactorer` stops at its turn limit.
- `pnpm check` fails for a reason unrelated to the change.
- A slice goes over budget: its core lines pass `Core lines per slice, hard cap`, or its criteria pass `Acceptance criteria per slice` (`AGENTS.md` Limits).

## Report

Tell the human:

- the spec path, your answers to the plan's questions, and each slice built and committed, with its PR link;
- the tests written and that they failed first, with the reason;
- the files changed;
- the refactor: its changes, nothing to change, undone (why) or skipped;
- each review round and its blocking findings, and how they were fixed;
- the last line of `pnpm check`, from your own run;
- open items: live procedures after merge, human setup, partial agent runs;
- for a light slice: the route, and the last `slice-size:` line.
