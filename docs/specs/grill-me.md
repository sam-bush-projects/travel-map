---
status: approved # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
evidence-date: 2026-12-25
---

# grill-me: a planning interview that ends in a brief both sides agree on

## Problem

A person who starts with a rough idea goes straight to `write-spec`, which drafts a whole spec and asks about the gaps at the end. By then the agent has already guessed what is being built and for whom, and the person has to find the wrong guesses in a long document. Anyone using the template needs a step before the spec that draws the plan out of them, one decision at a time, until both sides mean the same thing.

The method comes from the `grill-me` and `grilling` skills in Matt Pocock's skills plugin (MIT license). This skill is written for this repo and does not need that plugin installed.

## Scope

**In:**

- A `grill-me` skill in `.claude/skills/grill-me/SKILL.md` that interviews the person and writes a brief.
- `docs/briefs/_template.md`: the short brief the interview ends in.
- `write-spec` starts from a brief when one exists, and doesn't ask again what it settles.
- The skill in the `AGENTS.md` Skills table, the skill checker, the `README.md` first-feature step and the skills list in `docs/harness-bootstrap-prompt.md`.

**Out:** (each item says where it goes instead)

- Acceptance criteria, slices and file-level design → `write-spec` and `planner`, after the brief.
- Making the interview mandatory → not planned. A small fix or a clear request goes straight to `write-spec`.
- Checking the content of each brief in `pnpm check` → not planned. The person confirms it, and the spec made from it is checked.
- Porting to job-alerts and Portfolio → `template-sync`, one port per repo, after this merges.

## Behaviour

The person runs `/grill-me <idea>`, or says they want to plan or think through something before building it. The agent then:

1. Reads what the repo already says about the idea: `AGENTS.md`, the spec index, any brief on the same topic, and the code involved. It looks up facts itself and asks the person only for decisions.
2. Restates the idea in two or three sentences, so that a wrong reading shows up at once.
3. Asks in rounds. A round holds every question that can be answered now. A question that depends on an unanswered one waits for a later round. Each question is numbered and comes with a recommended answer and the reason for it, so the person can reply "yes to all" or "2: no, because …".
4. Covers these topics, skipping any that the idea or the repo already settles: the goal and who it is for, what success looks like, what is in and out, the main path a user takes, what happens when things go wrong, limits (data, cost, security, deadlines), and the smallest useful first version.
5. Follows up when an answer is vague or contradicts an earlier one or the repo. It names the conflict and does not pick a side silently.
6. Ends when no question is left open, or when the person says to stop. Every question still open then becomes an assumption, with the recommended answer.
7. Writes `docs/briefs/<slug>.md` from the template, shows it, and asks: "Is this what you want to build?" The brief stays `status: draft` until the person says yes. Then it becomes `status: agreed`, with the date.
8. Offers `write-spec` as the next step. When the brief lists more than one spec, it names the one to write first.

The brief has these sections, and should fit on one page: **Goal**, **Who it is for**, **Success looks like**, **In**, **Out**, **How it works**, **Decisions** (each with the reason), **Assumptions** (not confirmed by the person), **Specs to write** (in order).

`write-spec` looks for an agreed brief on the topic. It copies the brief's decisions into the spec's Decisions, turns each assumption into an open question with its default, and links the brief under Dependencies. With no brief it works as it does today. When a request is too vague to write a Problem section, it suggests `grill-me` once.

An agreed brief is not an approved spec. Nothing is built from a brief alone.

## Acceptance criteria

- **AC-1:** Given `.claude/skills/` and `AGENTS.md`, when `checkSkills()` runs, then it returns no errors with `grill-me` in `SKILL_NAMES`, a skills directory without `grill-me` returns `grill-me: missing skill directory in <dir>`, and the `AGENTS.md` Skills table has a `grill-me` row. — `packages/harness/test/skills.test.ts`
- **AC-2:** Given `grill-me`'s SKILL.md, when the test reads it, then its Steps say to look up facts and ask only for decisions, to ask in rounds with numbered questions, to give a recommended answer with each, to hold back a question that depends on an open one, and to turn unanswered questions into assumptions; and its Never section forbids writing code, tests or a spec during the interview and setting `status: agreed` without the person's yes. — `packages/harness/test/grill-me.test.ts`
- **AC-3:** Given `docs/briefs/_template.md`, when the test reads it, then its frontmatter has `status: draft` and it has the nine sections from Behaviour in that order, and `grill-me`'s Steps name the template and `docs/briefs/<slug>.md`. — `packages/harness/test/grill-me.test.ts`
- **AC-4:** Given `write-spec`, `README.md` and `docs/harness-bootstrap-prompt.md`, when the test reads them, then `write-spec`'s Steps use a brief only when it says `status: agreed`, turn its assumptions into open questions and still work without a brief; and the README's first-feature step and the bootstrap prompt's skill list name `grill-me`. — `packages/harness/test/grill-me.test.ts`
- **AC-5 (live procedure):** Given a real idea, when a human runs `/grill-me <idea>` in Claude Code in this repo, then the agent asks at least one round of numbered questions with recommended answers before it writes any file, and ends with a `docs/briefs/<slug>.md` whose status is `agreed` only after the human says yes. — results recorded below after merge.

## Slices

| #   | ACs                          | What ships                                                                                                                    | Est. core lines |
| --- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the `grill-me` skill, the brief template, and `write-spec` starting from an agreed brief, with their tests. | 260             |

One slice, because a brief that `write-spec` ignores is no use on its own. It changes three files outside tests and docs (two skills and `skills.ts`), so no size sign applies.

## Open questions

- **What the interview leaves behind.** → default: A.

  | Option                                                     | Basis    | Evidence                                                                                                                 | Source                       |
  | ---------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
  | **A. A one-page brief in `docs/briefs/` (recommended)**    | data     | Sessions here are one task each, so the next session needs a file to read. One idea can also need several specs.         | `AGENTS.md` Sessions         |
  | B. Go straight into a draft spec, with no brief            | judgment | One file fewer, but the person confirms their idea inside a long spec, and an idea that needs several specs has no home. |                              |
  | C. Nothing on disk, only the conversation, like the plugin | data     | The simplest, but the answers are lost when the session ends. The plugin's `grilling` skill names no output file.        | `mattpocock-skills:grilling` |

- **How many questions at a time.** → default: A.

  | Option                                                       | Basis    | Evidence                                                                                           | Source                       |
  | ------------------------------------------------------------ | -------- | -------------------------------------------------------------------------------------------------- | ---------------------------- |
  | **A. Every question that can be answered now (recommended)** | data     | This is how the plugin's `grilling` skill works. It takes fewer round trips when replies are slow. | `mattpocock-skills:grilling` |
  | B. One question at a time                                    | judgment | Easier to answer on a phone, but a plan with 15 decisions takes 15 replies.                        |                              |

- **The skill's name.** → default: A.

  | Option                          | Basis    | Evidence                                                                                                                         | Source |
  | ------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------- | ------ |
  | **A. `grill-me` (recommended)** | judgment | It is the name the maintainer already uses. The plugin's copy has the prefix `mattpocock-skills:`, so the two can sit together.  |        |
  | B. `plan-with-me`               | judgment | Says what it does to someone new to the template, but is easy to confuse with the `planner` agent, which plans an approved spec. |        |

## Decisions

Product-owner decisions, dated.

- 2026-12-25: Sam approved the spec as drafted, with every open question at its default: the interview ends in a one-page brief in `docs/briefs/`, each round asks every question that can be answered now, and the skill is named `grill-me`.

## Dependencies

- skills (implemented). Building this spec amends its AC-1 and AC-8 from five skills to seven, as `learning-loop` did for `retro`. They never recorded `port-template`, so this adds it too.
- evidence-based-recommendations (approved, not built). The open questions above already use its options table, so this spec needs no exemption when that check lands.

## Live procedure results

Filled in after merge: date, command, result, link.
