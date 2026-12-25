# Hook fixtures

Hand-written hook inputs for the guards in `.claude/hooks/`. Written on 2026-12-09 for `docs/specs/hooks.md`; `review.json` on 2026-12-13 for `docs/specs/pre-push-review.md`. Nothing here was fetched or recorded from a live session.

| File           | Guard           | Criteria                     |
| -------------- | --------------- | ---------------------------- |
| `secrets.json` | `secrets-guard` | AC-5, AC-6                   |
| `merge.json`   | `merge-guard`   | AC-8, AC-9, agent-queue AC-6 |
| `review.json`  | `review-gate`   | pre-push-review AC-6         |

## Shape

```json
{
  "deny": [{ "tool_name": "Bash", "tool_input": { "command": "..." } }],
  "allow": [{ "tool_name": "Bash", "tool_input": { "command": "..." } }]
}
```

Optional fields on a case:

- `kind` (`merge.json` deny cases only): `merge`, `auto-merge`, `approve`, `push-to-main`, `force-push` or `queue`. The guard must deny with that kind's own message.
- `currentBranch` (`merge.json` only): the branch `git push` with no refspec would push. Defaults to `claude/x` in the tests.
- `from` (`review.json` only): where the hook input's `cwd` points. `repo` (default) is the test repo, on `feature` with a review record for its tree; branch `x` has different, unreviewed content. `parent` is the directory above it, which is not a git repo.
- `reason` (`review.json` deny cases only): a substring of the deny reason.
- `note`: why the case is here.
- `knownFalsePositive`: a harmless command the guard denies on purpose, because a text check cannot tell it apart. Listed so the behaviour is visible and stays deliberate.

## Why hand-written

- The cases mirror the lists in the spec's AC-5, AC-6, AC-8 and AC-9, plus a few close variants.
- Hook input is a small, stable JSON shape (`tool_name`, `tool_input`). A recorded session would add noise and could hold secrets.
- `hooks-secrets.test.ts`, `hooks-merge.test.ts` and `hooks-review.test.ts` also check that every case named in the spec is present here, so a fixture cannot be dropped silently.
