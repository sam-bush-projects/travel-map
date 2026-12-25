---
status: approved
phase: product
packages: [api]
---

# too-many-lines: a fixture spec for checkSpecSlices()

## Problem

Hand-written fixture. Not a real feature.

## Acceptance criteria

- **AC-1:** Given a user, when they sign up, then a row exists. — `test/a.test.ts`
- **AC-2:** Given a row, when the user logs in, then a session starts. — `test/a.test.ts`
- **AC-3:** Given a session, when the user logs out, then it ends. AC-3 depends on AC-2. — `test/a.test.ts`
- **AC-4:** Given a bad password, when the user logs in, then the exit code is 1. — `test/a.test.ts`
- **AC-5:** Given a locked account, when the user logs in, then the error says `locked`. — `test/a.test.ts`
- **AC-6:** Given an admin, when they list users, then every user is shown. — `test/b.test.ts`
- **AC-7 (live procedure):** Given production, when a human runs `curl /health`, then it says `ok`. — results recorded below after merge.
- ~~**AC-8:** Given a guest, when they browse, then nothing is saved.~~ Dropped 2026-12-01.

## Slices

| #   | ACs                          | What ships                                                 | Est. core lines |
| --- | ---------------------------- | ---------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: sign up, log in and log out, end to end. | 380             |
| 2   | AC-6, AC-7                   | Admin list and health check.                               | 450             |

## Open questions

- None → default: none.

## Dependencies

None.
