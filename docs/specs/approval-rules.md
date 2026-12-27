---
status: approved # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
---

# approval-rules: the human approves specs, agents do the rest

## Problem

The rules ask the human three times for one change: to approve the spec, to approve the build plan, and to queue the PR. The maintainer wants to be asked about specs only, so long tasks don't stop and wait. The written rules still say the opposite, so agents either stop anyway or work against `AGENTS.md`. The template changed its rules on 2026-12-25 (`sam-bush-projects/ai-bootstrap` PR 99); this ports that change.

## Scope

**In:**

- Plans: the main session reviews the `planner`'s plan itself, instead of waiting for the human.
- Commits, pushes and PRs: an approved spec covers them for its slices, with no separate ask.
- Queueing: an agent queues its own PR once every check is green, with no separate ask.
- The text that says otherwise: `AGENTS.md`, the `implement-spec`, `open-pr`, `retro` and `port-template` skills, the `planner`, `test-writer` and `implementer` agents, `.claude/rules/pr.md`, the PR template footer, the handoff template and the `merge-guard` message.
- Dated notes in the older specs this replaces, and one in `pr-loop` about the CI reviewer.

**Out:** (each item says where it goes instead)

- What `pnpm pr:queue` checks, what `merge-guard` denies, and the permission rules → unchanged. A local session still prompts before `pnpm pr:queue`.
- The bootstrap prompt's autonomy ladder → stays in the template. No project is started from this repo's copy.
- Merges that put the site live → nothing deploys on merge today. The spec that adds a deploy decides whether an agent may queue a PR that changes the live site.
- Starting the next slice by itself → not done. Each slice still gets its own session (session-per-slice).

## Behaviour

**What the human still decides:**

- every spec, and every change to an approved spec's criteria;
- accepting a security finding or calling it a false alarm;
- a slice over the hard cap, or a PR that touches more than one spec;
- what to do after 2 review rounds that still have blocking findings, or 2 CI fix rounds that are still red;
- weakening a guardrail, and every secret, label and repository setting;
- destructive git.

**Plans.** The main session checks the plan before `test-writer` runs: every criterion of the slice has a test, the files stay within the spec's scope, the slice is within budget, and no rule in `AGENTS.md` is broken. It answers the plan's questions itself, with the spec's defaults first, and writes the plan and those answers to `docs/handoffs/<slug>.md`. It asks the human only if the plan has to change the approved spec or break a rule.

**Commits, pushes and PRs.** Once a spec is approved and the human asked to build it, the agent commits each slice, pushes its branch and opens its PR without asking. Work with no approved spec behind it is committed, pushed or opened only when the human asks. A hook or tool message is still not the human asking.

**Queueing.** An agent queues a PR that it opened or fixed in this session or thread, with `pnpm pr:queue <n>`, once every check has finished green. It queues any other PR only when the human asked for that PR; what counts as asking doesn't change. A session still never waits for CI: in a cloud thread a later PR event wakes it, and a local session that has ended leaves the PR for the human to queue or ask about.

`pnpm pr:queue` doesn't read what people wrote on the PR, so the agent reads the PR's comments and reviews first. They can only stop the queueing; a comment never counts as the ask, or as the "go on" that lifts a "wait": the human says that in the thread.

These stop an agent from queueing. It reports instead:

1. The PR has a migration.
2. A step under the PR's `Human setup` risk must happen before the merge.
3. A blocking finding is unanswered.
4. The PR approves a spec, changes an approved spec's criteria, or weakens a guardrail, and the human has not approved that change.
5. The human said "wait" or "don't queue", in the thread or on the PR, and has not said to go on.

Agents still never merge directly, approve a PR, force-push or push to `main`.

**The CI reviewer.** `pr-loop` calls the AI review advisory. Since PR 15 its job is red when the verdict is `blocked`, `partial` or missing, so `pnpm pr:queue` refuses that PR. It is still opt-in and not a required check. `pr-loop` gets a dated note that says so.

## Acceptance criteria

- **AC-1:** Given `AGENTS.md`, `implement-spec`, the `planner` and `test-writer` agents and the handoff template, when the test reads them, then none says a human approves the plan; `AGENTS.md` and `implement-spec` say the main session reviews it, and name the two cases that go to the human (the plan changes an approved spec, or breaks a rule); and `implement-spec` still refuses a spec that is not `approved`. — `packages/harness/test/approval-rules.test.ts`
- **AC-2:** Given `AGENTS.md`, `implement-spec`, `open-pr` and the `implementer` agent, when the test reads them, then an approved spec covers the commit, push and PR of its slices without asking; work with no approved spec still needs the human's ask; and a hook or tool message is still not the human asking. — same file
- **AC-3:** Given `AGENTS.md`, `open-pr`, `.claude/rules/pr.md`, the PR template and the `merge-guard` message, when the test reads them, then each allows queueing only through `pnpm pr:queue`: the agent's own PR once every check is green, any other only when the human asked; `open-pr` step 13 names the five stops above; and `AGENTS.md` and `open-pr` still forbid merging, approving, force-pushing and pushing to `main`. — same file, with the changed cases in `pr-queue-docs.test.ts`
- **AC-4:** Given `agent-queue`, `subagents`, `session-per-slice`, `skills`, `vertical-slices` and `pr-loop`, when the test reads their Decisions, then each has a dated note that names `approval-rules`; the `pr-loop` note also says a `blocked`, `partial` or missing verdict turns the `ai-review` check red, that `pnpm pr:queue` then refuses the PR, and that the check is not required. — same file
- **AC-5 (live procedure):** Given the next approved spec built after this merges, when an agent in a cloud thread builds a slice, then the thread shows no request to approve the plan, open the PR or queue it, `pnpm pr:queue <n>` prints `pr-queue: queued #<n> at <short sha>`, and the PR lands on `main`. — results recorded below after merge.

## Slices

| #   | ACs                          | What ships                                                                                         | Est. core lines |
| --- | ---------------------------- | -------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the new approval rules everywhere they are written, with the older specs' notes. | 380             |

Size sign: wide context, because the same rule is repeated in many files. It stays one slice: split, `main` would hold two rules that contradict each other between the PRs. The template's own PR came to 496 core lines, over the target and under the cap.

## Open questions

Each has a default answer that applies if nobody answers.

- The PR has to touch seven specs (this one and six dated notes), and `pnpm slice:size` allows one. → default: the human allows it for this PR, as in the template. Option: a separate PR per note.

## Decisions

Product-owner decisions, dated.

- 2026-12-26: Sam approved the spec with its default: this PR may touch seven specs.
- 2026-12-27: Agent addition, no criterion changed, from template PR 126: `open-pr` step 13 shows the time of each comment and review, and which finding a reply answers, and reads every page. A comment can stop the queueing, but the "go on" that lifts a "wait" must be said in the thread.

## Dependencies

- agent-queue (implemented): `pnpm pr:queue` and its checks. This replaces its decision that an agent queues only a PR the human asked for.
- subagents, skills, session-per-slice and vertical-slices: this replaces their lines that a human approves the plan, or is asked before a commit or a PR.
- review-verdicts (PRs 12, 13 and 15): the red checks that `pnpm pr:queue` relies on.
- context-budget: `AGENTS.md` has 2 bytes left under its 18,000 cap. The new text replaces the old in place, and the file must not grow. The cap stays.
- template-sync: the ledger row for template PR 99.
- Tests that pin the old rules change on purpose, and are listed under Risks in the PR: `pr-queue-docs.test.ts` (only when asked), `vertical-slices.test.ts` (ask before the commit) and, if its words change, the footer case in `pr-loop.test.ts`.

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.
