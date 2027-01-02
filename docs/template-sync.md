# Template sync

Upstream: sam-bush-projects/ai-bootstrap
Since: 2026-12-25

| Template PR | Status  | Port | Notes                                                                                                    |
| ----------- | ------- | ---- | -------------------------------------------------------------------------------------------------------- |
| #90         | ported  |      | In the template copy.                                                                                    |
| #91         | ported  |      | In the template copy.                                                                                    |
| #93         | adapted | #8   | Bootstrap prompt left out; the note on five agents is in `refactor-step.md`, not `subagents.md`.         |
| #100        | adapted | #8   | Fixes #93, so it ships with it (Sam, 2026-12-26). Bootstrap prompt left out.                             |
| #95         | adapted | #9   | `AGENTS.md` trimmed to fit its caps. The PR template and `open-pr` gain only the `Refactor:` line.       |
| #94         | adapted | #12  | Slice 2 of `review-verdicts`. The note in `agent-queue.md` came in its own docs PR.                      |
| #102        | adapted | #12  | Ships with #94. Parser from job-alerts #179, plus comments on a bullet or in a quote.                    |
| #103        | ported  | #13  | Slice 4 of `review-verdicts`, its own PR: with #94 and #102 it passes the 600-line cap.                  |
| #96         | adapted | #15  | Slice 3 of `review-verdicts`. `pr-verdicts.mjs` unchanged: it already counts every second line.          |
| #98         | skipped |      | Records the template's own AC-13 live check. Ours is pending in `docs/setup.md`.                         |
| #99         | adapted | #16  | Bootstrap prompt, README and the template's own `pr-loop` AC-8 result left out.                          |
| #118        | adapted | #31  | Fixes slice 2 of `review-verdicts`. Only three fixes: the rest of the parser came with #12.              |
| #120        | adapted | #53  | Follow-up to #118. Script and test cases as in the template; own handoff note.                           |
| #101        | adapted | #33  | AC-12 of `pr-loop`, same rules, this project's dates. Bootstrap prompt left out.                         |
| #115        | adapted | #32  | Slice 1 of `evidence-based-recommendations`. The exempt list names this repo's own specs.                |
| #116        | adapted | #34  | Slice 2 of `evidence-based-recommendations`. Only docs differ: handoff, `docs/evidence.md`.              |
| #117        | adapted | #36  | Slice 3 of `evidence-based-recommendations`. `retro` step 1 also covers a retro with no measures.        |
| #104        | adapted | #37  | Rules only, with no red-run exception. `retro-collect-accuracy` (spec only) comes with #106.             |
| #105        | adapted | #38  | `setup-check` also gets a Slices table and no longer needs its two exemptions.                           |
| #129        | adapted | #40  | Ported ahead of #106. Only the names of the other projects differ.                                       |
| #106        | adapted | #42  | Also brings #104's `retro-collect-accuracy` spec, own numbers. Bootstrap prompt left out.                |
| #107        | adapted | #43  | Docs only: our own AC-5 result of `retro-collect-accuracy` (PR 42), not the template's.                  |
| #108        | adapted | #44  | Slice 1 of `commit-conventions`. Code and tests unchanged; only docs are edited by hand.                 |
| #109        | adapted | #45  | Slice 2 of `commit-conventions`. Workflow, ruleset file and tests unchanged; own ruleset id and handoff. |
| #110        | adapted | #46  | Docs only: the text of `pr-loop`, with this project's dates and handoff.                                 |
| #126        | adapted | #47  | Only what was new: times, reply ids, paging, where a "go on" counts. Step 13 had the rest since #16.     |
| #127        | adapted | #48  | Same limits and rule. `packages/web` starts no processes in unit tests, so it keeps the defaults.        |
| #128        | adapted | #49  | Slice 1 fix of `evidence-based-recommendations`. Code, tests and rule unchanged; own handoff state.      |
| #111        | adapted | #50  | Slice 1 of `usage-handoff`. Hook, status line and tests unchanged; own `AGENTS.md` trims and handoff.    |
| #114        | adapted | #50  | Ships with #111: corrects a sentence that #111 adds.                                                     |
| #112        | adapted | #51  | Slice 2 of `usage-handoff`. Code and tests unchanged; own `AGENTS.md` trims and handoff.                 |
| #113        | adapted | #52  | Slice 3 of `usage-handoff`. Script, skill and tests unchanged; own `AGENTS.md` trims and handoff.        |
| #119        | adapted | #55  | Docs only: same cleanup rules and deletions. Own dates and handoff notes; parser port notes left out.    |
| #121        | adapted | #57  | Docs only: a finished handoff is deleted, in `session-per-slice` and the spec workflow. Own dates.       |
| #124        | adapted | #59  | Slice 4 of `usage-handoff`. Scripts, skill and tests unchanged; own handoff, no `grill-me` note.         |
| #130        | adapted | #60  | Follow-up to #120. Script and test cases as in the template; own handoff note.                           |
| #131        | skipped |      | Spec of the `harness-eval` pilot, which tests the template itself. The spec says it is not ported.       |
| #132        | skipped |      | Slice 1 of `harness-eval`: same reason as #131.                                                          |
| #133        | adapted | #63  | Follow-up to #130. Stricter than the template: a stray backtick in a tag hides no second line.           |
| #134        | skipped |      | Slice 2 of `harness-eval`, part 1: same reason as #131.                                                  |
| #135        | adapted | #64  | Follow-up to #133. Replaces our own tag fix from #63; script as in the template. Own handoff note.       |
| #136        | skipped |      | Slice 2 of `harness-eval`, part 2: same reason as #131.                                                  |
| #138        | adapted | #87  | Rules only: retro, prompt, README and handoff notes left out. `retro-collect-week` comes once built.     |
| #140        | adapted | #91  | Slice 1 of `retro-collect-week`. Its spec came first, in #89. Own AC-5 and handoff; rest as is.          |
| #141        | adapted | #95  | Slice 2 of `retro-collect-week`. Script, fixture and tests unchanged; own AC-5 row and handoff.          |
| #145        | adapted | #97  | Closes `retro-collect-week`. Own AC-5 result; the options row and the Portfolio note do not apply here.  |
| #146        | adapted | #107 | Counts `1 round` and reads past double backticks. Code, fixture and tests unchanged; own dated approval. |
| #147        | adapted | #100 | Newline rule only: `docs/setup.md` already has the Node 26 fix. The template's handoff note is left out. |
| #148        | adapted | #105 | Slice 4 of `cross-pr-conflicts`. Workflow, test and script unchanged; own cancelled count and handoff.   |
| #149        | adapted | #109 | Handoff edit before the review in `open-pr`. Skill and tests unchanged. Bootstrap prompt left out.       |
| #150        | adapted | #111 | Follow-up to #146. Script, fixture and tests unchanged; no handoff note, since the spec is finished.     |
| #152        | adapted | #117 | Slice 2 of `grill-me`. Skills and tests unchanged; own counts and handoff. Prompt version left at 2.5.   |
| #151        | ported  | #118 | Follow-up to #149. Both test edits unchanged. No handoff note, since the template has none for it.       |
| #157        | adapted | #127 | `publish.yml` too; keeps our `esbuild` and `workerd` build blocks and the `ws` override.                 |
| #160        | adapted | #128 | Follow-up to #157. Code, skill and tests unchanged; spec notes name where the template made them.        |
| #164        | adapted | #129 | Spec of `light-route`. Behaviour and criteria word for word; the counts are marked as the template's.    |
| #169        | adapted |      | Slice 1 of `light-route`. Code, skills and tests unchanged; own `AGENTS.md` trims and handoff.           |
