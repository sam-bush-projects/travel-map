# Retro fixtures

Hand-written `--input` files for `scripts/retro-collect.mjs`. Written on 2026-12-11 for `docs/specs/learning-loop.md` (AC-1 to AC-6). Nothing here was fetched from GitHub or copied from a real PR. The SHAs are 64-hex values (this repo uses SHA-256 object IDs), made up for the fixtures.

| Path                        | What it is                                                                       | Criteria                                |
| --------------------------- | -------------------------------------------------------------------------------- | --------------------------------------- |
| `week.json`                 | Four PRs merged since 2026-12-07, plus one closed unmerged and one merged older  | AC-1, AC-3, AC-4; vertical-slices AC-10 |
| `shared-branch.json`        | Two PRs on one branch name, different SHAs; one SHA has a re-run check           | AC-2                                    |
| `empty-week.json`           | One PR, merged 2026-12-05, before the window                                     | AC-5; retro-collect-week AC-1           |
| `template-placeholder.json` | One PR whose body still has the PR template's `Reviewer (in session)` comment    | AC-4                                    |
| `not-json.txt`              | Plain text, for the invalid-JSON error                                           | AC-6                                    |
| `agent-author.json`         | Four PRs whose commits differ by author email and trailer                        | agent-commits AC-1 to AC-3              |
| `accuracy.json`             | Six PRs: merge, cancelled and bot cases, and a title with a backslash and a pipe | retro-collect-accuracy AC-1 to AC-4     |
| `follow-up.json`            | Three PRs whose titles name `record` at the start, after a prefix and mid-title  | commit-conventions AC-8                 |
| `until.json`                | Two PRs, merged one minute apart on either side of midnight UTC, 2026-12-14      | retro-collect-week AC-1, AC-2           |
| `review-rounds.json`        | Eleven PRs whose bodies differ in the `Reviewer (in session)` line               | retro-collect-week AC-4                 |

## Shape of the JSON files

It mirrors the REST responses `gh api` returns, keyed the way the collector fetches them:

```json
{
  "pulls": [
    {
      "number": 1,
      "title": "…",
      "body": "…",
      "merged_at": "2026-12-07T16:00:00Z",
      "head": { "ref": "branch" }
    }
  ],
  "commits": { "1": [{ "sha": "<64 hex>", "commit": { "message": "…" } }] },
  "checkRuns": { "<64 hex>": [{ "name": "check", "conclusion": "success" }] },
  "comments": { "1": [{ "user": { "login": "github-actions[bot]" } }] },
  "files": { "1": [{ "filename": "src/a.ts", "additions": 3, "deletions": 1 }] }
}
```

## What `week.json` implies (since 2026-12-07)

| PR   | Agent commits | Human commits | CI runs | Red runs | Review rounds | Bot comments | Core lines | Flag                |
| ---- | ------------- | ------------- | ------- | -------- | ------------- | ------------ | ---------- | ------------------- |
| #101 | 2             | 0             | 3       | 0        | 2             | 0            | 40         | (none)              |
| #102 | 1             | 1             | 3       | 1        | 1             | 0            | 20         | `human fix, red CI` |
| #103 | 1             | 1             | 2       | 0        | ?             | 1            | ?          | (none)              |
| #104 | 1             | 0             | 1       | 0        | ?             | 0            | 10         | `follow-up`         |

- #101: one agent commit marked by `Co-Authored-By: Claude …`, one by `Claude-Session:`. A `skipped` check run counts as a run, not a red run.
- #102: an agent commit, then a human commit. Its first commit has a `failure` run, which is red, and a `cancelled` run, which is not (`docs/specs/retro-collect-accuracy.md`).
- #103: a human commit (its subject mentions Claude Code but has no trailer), then an agent commit. A human commit before the first agent commit is not a hand fix. No `Reviewer (in session)` line. One `[bot]` comment and one human comment.
- Core lines come from `files` (REST `pulls/{n}/files` shape), keyed by PR number. Additions plus deletions, minus lockfiles and `test/fixtures/` files.
  - #101: `packages/x/src/widget.ts` 30+10 counts; `pnpm-lock.yaml` 400+100 and `packages/x/test/fixtures/widget.json` 200 do not: 40.
  - #102: `parser.ts` 12+3 and `parser.test.ts` 5 (a test file, not a fixture) count: 20.
  - #103: no `files` entry: `?`.
  - #104: title starts with `Record`, so `follow-up`. One agent commit, one green check, no comments. 8+2: 10.
  - #99 has 700 lines but is outside the window.
- #100 (`merged_at: null`) and #99 (merged 2026-12-04) are not in the output. Totals: 4 PRs, 5 agent commits, 2 human commits, 9 CI runs, 1 red runs, 1 bot comments, 2 flagged.

## What `shared-branch.json` implies

- #110 and #111 share the head branch `claude/project-thread-alfdcq`.
- #110: one commit, whose `check` failed and was re-run green: 2 CI runs, 1 red.
- #111: two commits, with 2 and 1 check runs (one `timed_out`): 3 CI runs, 1 red.
- Matching by branch name would give both PRs 5 runs.

## What `agent-author.json` implies (since 2026-12-07)

Written on 2026-12-16 for `docs/specs/agent-commits.md` (AC-1 to AC-3). Commits carry `commit.author.email`, as in REST `pulls/{n}/commits`.

| PR   | Agent commits | Human commits | Flag        | Why                                                                                    |
| ---- | ------------- | ------------- | ----------- | -------------------------------------------------------------------------------------- |
| #201 | 1             | 0             | (none)      | Author `noreply@anthropic.com`, no trailer (AC-1)                                      |
| #202 | 1             | 1             | `human fix` | `Co-Authored-By: Claude` trailer with a human email; then a commit with neither (AC-2) |
| #203 | 1             | 1             | `human fix` | Author `NoReply@Anthropic.com` (case-insensitive), then a human commit (AC-3)          |
| #204 | 2             | 0             | (none)      | Only author-only agent commits (AC-3)                                                  |

All check runs are green. Totals: 4 PRs, 5 agent commits, 2 human commits, 2 flagged.

## What `accuracy.json` implies (since 2026-12-07)

Written on 2026-12-26 for `docs/specs/retro-collect-accuracy.md` (AC-1 to AC-4). Commits carry `parents` (a list of `{ "sha": … }`), as in REST `pulls/{n}/commits`. A commit with two or more is a merge. The other fixtures have no `parents`, so none of their commits is a merge.

| PR   | Agent commits | Human commits | CI runs | Red runs | Flag        | Why                                                                                     |
| ---- | ------------- | ------------- | ------- | -------- | ----------- | --------------------------------------------------------------------------------------- |
| #301 | 1             | 0             | 2       | 0        | (none)      | An agent commit, then a two-parent merge by a human; its check run still counts (AC-1)  |
| #302 | 1             | 1             | 2       | 0        | `human fix` | An agent commit, then a one-parent human commit titled `Merge duplicate rows` (AC-1)    |
| #303 | 1             | 0             | 2       | 0        | (none)      | One `success` and one `cancelled` run (AC-2)                                            |
| #304 | 1             | 0             | 2       | 2        | `red CI`    | One `failure` and one `timed_out` run (AC-2)                                            |
| #305 | 1             | 0             | 3       | 0        | (none)      | An agent commit, then two Dependabot commits, the second with a mixed-case email (AC-3) |
| #306 | 1             | 0             | 1       | 0        | (none)      | Title `Escape a\|b`: its cell is `Escape a\\\|b` (AC-4)                                 |

Totals: 6 PRs, 6 agent commits, 1 human commit, 12 CI runs, 2 red runs, 2 flagged.

## What `follow-up.json` implies (since 2026-12-07)

Written on 2026-12-26 for `docs/specs/commit-conventions.md` (AC-8). Each PR has one agent commit and one green check.

| PR   | Title                     | Flag        |
| ---- | ------------------------- | ----------- |
| #401 | `Record x`                | `follow-up` |
| #402 | `docs(specs): record x`   | `follow-up` |
| #403 | `docs: add a record type` | (none)      |

Totals: 3 PRs, 3 agent commits, 0 human commits, 2 flagged.
