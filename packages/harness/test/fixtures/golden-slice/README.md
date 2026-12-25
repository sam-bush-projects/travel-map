# Golden slice fixtures

Hand-written project roots for `checkGoldenSlice(root, agentsMd)` in `packages/harness/src/specs.ts`. Written on 2026-12-14 for `docs/specs/vertical-slices.md` (AC-13). Nothing here is a real feature.

Each directory is one `root`. Its `AGENTS.md` has a Limits table (400 core lines, 5 criteria per slice) and a `## Golden slice` section whose lines are ``- `<path>` — <role>``, paths relative to the root. The spec, `specs/order-discounts.md`, is a copy of `docs/examples/sliced-feature-spec.md` and is alone in its directory. The `src/` files only need to exist; nothing runs them. Each case has one problem, so it gives exactly one message.

| Directory         | Problem                                                                 | Message contains                                           |
| ----------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------- |
| `missing-path/`   | The `doc` line names `docs/walkthrough.md`, which doesn't exist         | `golden slice:`, `docs/walkthrough.md`, `does not exist`   |
| `missing-domain/` | No line has the `domain` role (`src/domain.ts` exists but isn't listed) | `golden slice:`, `domain`, `role`                          |
| `no-skeleton/`    | The spec's slice 1 What ships doesn't start with `Walking skeleton:`    | `golden slice:`, `order-discounts.md`, `Walking skeleton:` |

Messages start with `golden slice:`.
