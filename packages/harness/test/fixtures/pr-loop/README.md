# PR loop fixtures

Hand-written PR bodies for `scripts/pr-spec-path.mjs`. Written on 2026-12-10 for `docs/specs/pr-loop.md` (AC-3). Nothing here was fetched from GitHub or copied from a real PR.

| Path              | What it is                                                       | Criteria |
| ----------------- | ---------------------------------------------------------------- | -------- |
| `spec-lines.json` | One case per PR body: the body, and the exit and output it needs | AC-3     |

## Shape of `spec-lines.json`

```json
[
  {
    "name": "valid line for an existing spec",
    "body": "## Spec\n\nSpec: docs/specs/pr-loop.md\n",
    "exit": 0,
    "stdout": "docs/specs/pr-loop.md",
    "note": "..."
  },
  {
    "name": "no Spec line",
    "body": "## Spec\n\nNone.\n",
    "exit": 1,
    "reason": "line in the PR body",
    "note": "..."
  }
]
```

- `name`: the test title.
- `body`: the PR body, passed to the script in `PR_BODY`.
- `exit`: the exit code the script must return.
- `stdout`: for exit 0, the path the script must print (output is trimmed).
- `reason`: for exit 1, text the single `pr-spec-path:` line on stderr must contain (case-sensitive): `line in the PR body`, `more than one`, `pattern` or `missing`.
- `note`: what the case tests.

## Why hand-written

- The cases mirror the list in the spec's AC-3: a valid line, the same body with `\r\n` line endings, no line, two lines, five paths that break the pattern, and a well-formed path to a spec that does not exist.
- The valid cases use `docs/specs/pr-loop.md`, which exists in the repo copy the test runs in. The two-line case uses two existing specs, so it fails only on the count.
- `pr-spec-path.test.ts` checks that every case the spec lists is in `spec-lines.json`, so a case cannot be dropped silently.
