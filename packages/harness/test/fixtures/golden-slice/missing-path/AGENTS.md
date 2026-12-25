# AGENTS.md

Fixture for `checkGoldenSlice()`. Not a real project.

## Limits

| Limit                         | Value | Set in                          |
| ----------------------------- | ----- | ------------------------------- |
| Core lines per slice          | 400   | `packages/harness/src/specs.ts` |
| Acceptance criteria per slice | 5     | `packages/harness/src/specs.ts` |

## Golden slice

The reference slice new features copy: slice 1 of `order-discounts`.

- `specs/order-discounts.md` — spec
- `src/domain.ts` — domain
- `src/handler.ts` — handler
- `src/handler.check.ts` — test
- `docs/walkthrough.md` — doc
