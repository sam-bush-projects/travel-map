---
status: implemented # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
---

# agent-commits: tell agent commits from human commits without Claude trailers

## Problem

`retro-collect` counts a commit as an agent commit only when its message has a `Co-Authored-By: Claude` trailer or a `Claude-Session:` line. On 2026-12-13 the maintainer dropped those trailers. Since then, every agent commit counts as human, so the weekly retro undercounts agent work and flags `human fix` on PRs that no human touched (PRs 31 and 34).

## Scope

**In:**

- An agent-author rule in `scripts/retro-collect.mjs`: a commit whose author email is on the agent list is an agent commit, with or without a trailer.
- The agent list lives in one place, `AGENT_AUTHORS` in `scripts/retro-collect.mjs`, default `noreply@anthropic.com`.
- The old trailers still count, so history before 2026-12-13 stays right.
- `open-pr` step 5 says how a local session sets that author on its commits.

**Out:** (each item says where it goes instead)

- Re-counting past retros → the next retro reads the new numbers; past retro files are not edited.
- Any PR-level or branch-name rule → not needed while commits carry the author.

## Behaviour

- **Agent commit:** the commit's `commit.author.email` (REST `pulls/{n}/commits`) matches an entry in `AGENT_AUTHORS`, case-insensitive, or the message has one of the old trailers. Everything else is a human commit.
- **Human fix:** unchanged. A human commit after an agent commit in the same PR flags `human fix`.
- **Local sessions:** cloud sessions already commit as `Claude <noreply@anthropic.com>`. In a local session, `open-pr` step 5 commits with `git commit --author "Claude <noreply@anthropic.com>" -F -`. The commit stays signed by the human's key. Only the author field changes.
- No trailer and no attribution line is added to any commit or PR body.

## Acceptance criteria

- **AC-1:** Given a `week.json`-style fixture with a commit whose author email is `noreply@anthropic.com` and whose message has no trailer, when the collector runs, then that commit counts in Agent commits. — `packages/harness/test/retro-collect.test.ts`
- **AC-2:** Given a commit with a `Co-Authored-By: Claude` trailer and a human author email, then it still counts as an agent commit. Given a commit with neither, then it counts as a human commit. — `retro-collect.test.ts`
- **AC-3:** Given a PR with an author-only agent commit followed by a human commit, then its row is flagged `human fix`. Given a PR with only author-only agent commits, then it has no `human fix` flag. — `retro-collect.test.ts`
- **AC-4:** Given `.claude/skills/open-pr/SKILL.md`, when the test reads step 5, then it shows `--author "Claude <noreply@anthropic.com>"` for local sessions, and names no `Co-Authored-By` trailer. — `packages/harness/test/skills.test.ts`
- **AC-5 (live procedure):** After merge, the maintainer runs `pnpm retro:collect --since 2026-12-13` where `gh` is signed in. PRs 31 and 34 show their agent commits under Agent commits and no `human fix` flag. Results recorded below.

## Slices

| #   | ACs                          | What ships                                                                                     | Est. core lines |
| --- | ---------------------------- | ---------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the author rule in the collector, its fixture tests, and the `open-pr` step. | 120             |

## Open questions

Each has a default answer that applies if nobody answers.

- What marks an agent commit? → default: the author email `noreply@anthropic.com`. Options: the author email; a neutral `Agent: true` trailer; the `claude/` branch prefix (per PR, not per commit, so it can't place `human fix`).
- Should local sessions set the author? → default: yes, through `open-pr` step 5. Without it, local agent commits count as human.
- Should the old trailer rule go? → default: no. It keeps commits before 2026-12-13 counted right.

## Decisions

Product-owner decisions, dated.

- 2026-12-16: approved with every default: the author email `noreply@anthropic.com` marks an agent commit; local sessions set it through `open-pr` step 5; the old trailer rule stays for history.
- 2026-12-13: no `Co-Authored-By` or `Claude-Session` trailers on commits, and no "Generated with Claude Code" line on PRs.

## Dependencies

- learning-loop (implemented): the collector and its `week.json` fixture.
- skills (implemented): `open-pr` and `skills.test.ts`.

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.

- **AC-5, 2026-12-16:** after PR 38 merged, ran `node scripts/retro-collect.mjs --since 2026-12-13 --repo sam-bush-projects/ai-bootstrap` in a cloud thread with `gh` signed in. PR 31 shows 1 agent and 0 human commits, PR 34 shows 2 agent and 0 human, and neither has a `human fix` flag (both had it before this change). Passed.
