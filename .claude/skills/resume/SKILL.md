---
name: resume
description: Picks up open work from its handoff, or cleans up when nothing is open. Use when a session starts from a handoff's start line, or with no task named.
---

# resume

You carry on where an earlier session stopped, from what it wrote down, not from a retelling. When nothing is open, you clear away what is finished.

## Read first

- `AGENTS.md` (in context): Sessions, Boundaries, Guardrails.
- The handoff you pick up, `docs/handoffs/<slug>.md`, and its spec. `docs/handoffs/_template.md` shows its sections.
- `.claude/skills/implement-spec/SKILL.md`, when the work is a slice of a spec.

## Steps

1. Start from latest main, in your own worktree, and list the open work. With uncommitted files, keep them: don't switch or merge over them.

   ```sh
   git status
   git fetch origin main
   git merge --ff-only origin/main
   pnpm install
   pnpm handoffs
   ```

   If the fast-forward fails because the branch has its own commits, carry on: step 2 picks the branch, and the list comes from this branch's files, not main's. If it fails because main changed `.claude/` (read-only to sandboxed Bash), stop and ask the human to run `git merge --ff-only origin/main` in the worktree from their own shell.

   An uncommitted handoff exists only in the worktree where it was written: if the one you expect is not listed, look in the other worktrees (`git worktree list`).

2. Open work: take the handoff the human named, or the only open one. With several and none named, ask which. Then:
   - Read it and its spec.
   - Switch to the branch it names. If it exists only on origin, fetch it and start from `origin/<branch>` in the command below. A new branch starts from origin/main:

     ```sh
     git switch --no-track -c <branch> origin/main
     ```

   - Run `pnpm install` and `pnpm check`.
   - A slice's row stays `in review` until the next slice starts. If its PR is merged, that slice is done: go on with the first one that is `not started`. With none left, what remains is in Next session, such as a live check.
   - Continue from its `Now:` line; without one, from its start line. For a slice of a spec, follow `implement-spec` with the reviewed plan from the file.

3. Nothing open: do the `cleanup:` items `pnpm handoffs` lists. With none listed, there is nothing to clean up.
   - A stale handoff file: first move each lesson in it that still applies to the rule, skill or package `AGENTS.md` it belongs in, and each open follow-up to another open handoff (or a new one with `spec: none`). Then delete it in the working tree. Ask the human once to commit this, in their own PR (`open-pr`).
   - Merged worktrees, before their branches (git won't delete a checked-out branch): list those with no uncommitted files and ask once. Only after a yes, run `git worktree remove <path>` for each. Name the ones with uncommitted files and leave them. A worktree with no commits yet also counts as merged, so another session may be using it.
   - Merged local branches: list them and ask once. Only after a yes, run `git branch -d <name>` for each.
   - A branch git refuses to delete (usual after a squash merge): report it and give the human the `git branch -D <name>` command to run. Never run it yourself. If it is still checked out in a worktree that stays, `-D` fails too: name the worktree instead.

4. Report.

## Never

- Never run `git branch -D`, and never delete a remote branch.
- Never re-approve a handoff's plan, or plan its slices again, unless its Plan says `No plan yet` and the slice is full.
- Never force a worktree removal, or delete the handoff of a spec that is still open.
- Never remove a worktree or delete a branch without asking first.
- Never commit, push or open a PR that neither the approved spec nor the human's ask covers.

## Stop and report if

- `pnpm handoffs` exits 1: give its `handoffs:` line.
- The fast-forward to main fails on `.claude/` files.
- Several handoffs are open and the human named none.
- The branch or the uncommitted files that the `Now:` line names are not there.
- `pnpm check` fails for a reason the handoff doesn't explain and you cannot fix within its work.

## Report

Tell the human:

- what you picked up: the handoff, the slice and the next action; or
- what you cleaned up, and what waits for their answer;
- the last line of `pnpm check`, if you ran it.
