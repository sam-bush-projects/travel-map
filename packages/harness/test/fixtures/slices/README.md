# Slices fixtures

Hand-written spec directories for `checkSpecSlices()` in `packages/harness/src/specs.ts`. Written on 2026-12-13 for `docs/specs/vertical-slices.md` (AC-2, AC-4). Nothing here is a real feature.

Each directory is one `specsDir`. Each spec has AC-1 to AC-7 and a struck-through AC-8 that is in no slice. Every bad spec is a copy of `good/good.md` with one change, so it gives exactly one message. The tests run them with a Limits table of 400 core lines and 5 criteria per slice.

| Directory         | Change from `good`                                                        | Message contains                                          |
| ----------------- | ------------------------------------------------------------------------- | --------------------------------------------------------- |
| `good/`           | None. Slice 1 has exactly 5 criteria; slice 2 has exactly 400 core lines. | no message                                                |
| `no-table/`       | No `## Slices` section                                                    | `no-table.md`, `no Slices table`                          |
| `unsliced-ac/`    | AC-7 is in no slice                                                       | `unsliced-ac.md`, `AC-7`, `in no slice`                   |
| `duplicate-ac/`   | AC-5 is in slices 1 and 2                                                 | `duplicate-ac.md`, `AC-5`, `in more than one slice`       |
| `unknown-ac/`     | Slice 2 names AC-9, which the spec doesn't have                           | `unknown-ac.md`, `slice 2`, `unknown criterion AC-9`      |
| `too-many-acs/`   | Slice 1 has 6 criteria                                                    | `too-many-acs.md`, `slice 1`, `criteria (budget 5)`       |
| `too-many-lines/` | Slice 2 has 450 core lines                                                | `too-many-lines.md`, `slice 2`, `core lines (budget 400)` |
| `no-skeleton/`    | Slice 1's What ships doesn't start with `Walking skeleton:`               | `no-skeleton.md`, `slice 1`, `Walking skeleton:`          |
| `legacy/`         | `hooks.md`, no `## Slices` section; `hooks` is in `LEGACY_UNSLICED`       | no message                                                |

Message format: `<file>: slice <n>: <problem>`, or `<file>: <problem>` when there is no slice number.
