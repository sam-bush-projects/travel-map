# MCP fixtures

Hand-written `.mcp.json` configurations for `checkMcpConfig()` in `packages/harness/src/mcp.ts`. Written on 2026-12-09 for `docs/specs/mcp.md`. Nothing here was fetched from GitHub or recorded from a live session. Every token is fake.

| Path         | What it is                                                                                                        | Criteria   |
| ------------ | ----------------------------------------------------------------------------------------------------------------- | ---------- |
| `good/`      | Configurations that pass: the spec's `.mcp.json` verbatim, a smaller toolset list, and all-lowercase header names | AC-4, AC-7 |
| `bad/`       | The good configuration with one change each. Every file must fail                                                 | AC-3, AC-7 |
| `cases.json` | Manifest of the bad files: the server and the rule word each failure must name                                    | AC-3, AC-7 |

## Shape of `cases.json`

```json
[
  {
    "file": "header-extra-tools.json",
    "server": "github",
    "ruleWord": "not allowed",
    "criterion": "AC-7",
    "note": "..."
  }
]
```

- `file`: a file name in `bad/`.
- `server`: the server the problem must start with. `.mcp.json` for problems with no server to name (malformed JSON, no `mcpServers`).
- `ruleWord`: text the problem must contain (case-sensitive).
- `criterion`: optional. The criterion the case proves; absent means AC-3.
- `note`: what the file changes.

## Why `malformed.json.txt`

Prettier cannot format broken JSON, so `pnpm format` and the check would fail on a `.json` file. The `.txt` extension makes Prettier skip it without a `.prettierignore` entry.

## Why hand-written

- The cases mirror the list in the spec's AC-3, plus the plan's `env-default.json` (`${VAR:-default}` is rejected).
- `token-embedded.json` comes from review round 1: a token embedded after a non-space boundary (`token=ghp_…`) is rejected.
- The `header-*.json` files and `good/lowercase-headers.json` come from review round 2 (AC-7): header names are compared ignoring case, duplicates fail, and only the four known headers are allowed. Their manifest entries have `"criterion": "AC-7"` and rule word `duplicates` (duplicate headers) or `not allowed` (extra header).
- `token-other-header.json` and `token-embedded.json` add a header that is not allowed, so they also fail the header rule. Their AC-3 tests only need the `token` problem.
- `mcp.test.ts` checks that every case the spec lists is in `cases.json` and that every file in `bad/` is in it, so a fixture cannot be dropped silently.
