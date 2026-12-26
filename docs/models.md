# Models

The only place models are chosen. Spec: `docs/specs/model-selection.md`.

Checked: 2026-12-23

Models are aliases (`opus`, `sonnet`, `haiku`), never full IDs.

## Agents

`pnpm check` fails when an agent file or a Claude workflow differs from its row.

| Runs                                     | Model  | Effort | Why                                                                                                       |
| ---------------------------------------- | ------ | ------ | --------------------------------------------------------------------------------------------------------- |
| `planner`                                | opus   | medium | Turns a spec into decisions every later step follows. A wrong plan costs the whole slice.                 |
| `test-writer`                            | sonnet | medium | Well-scoped: the criteria and the AC → test map are given, and the tests must fail first.                 |
| `implementer`                            | sonnet | medium | Well-scoped: an approved plan, failing tests and `pnpm check` say when it is done.                        |
| `refactorer`                             | sonnet | medium | Well-scoped: the files are fixed, the tests catch broken behaviour and the `reviewer` reads the result.   |
| `reviewer`                               | opus   | high   | Last check before a push. It must find what the author missed.                                            |
| `.github/workflows/ai-review.yml`        | opus   | high   | The same job as `reviewer`. Must be explicit: the default for a `claude setup-token` token is Sonnet 5.6. |
| `.github/workflows/conflict-autofix.yml` | sonnet | medium | Well-scoped: merge `main` and resolve the listed files, or stop.                                          |

## Sessions

Advice only: the human picks the model when starting a session.

| Session                                                                         | Model  | Why                                                                        |
| ------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------- |
| Write or amend a spec, run a retro                                              | opus   | Open-ended judgment, little to check it against.                           |
| Build a slice (`implement-spec`)                                                | opus   | Runs the agents, checks their reports, reads the diff. The bulk is Sonnet. |
| Fix one red CI check, port a merged slice, record a live result, small docs fix | sonnet | Small and well-scoped, with a check or a merged PR to compare with.        |
| A bug nobody has explained yet                                                  | opus   | The cause is unknown, so the task is not well-scoped.                      |

## Rules

- The main session passes no `model` or `effort` when it starts an agent, because either would override the agent file. One exception: when a `reviewer` round has blocking findings, the `implementer` or `test-writer` run that fixes them gets `model: opus`. The limit of 2 review rounds does not change.
