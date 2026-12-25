# pr-queue fixtures

Hand-written inputs for `scripts/pr-queue.mjs` (`docs/specs/agent-queue.md`), written 2026-12-23. Nothing here was fetched from GitHub. The repository is the made-up `o/r`; the shapes follow the GitHub REST responses.

- `gh.mjs` stands in for `gh`. It logs each call's arguments to `PR_QUEUE_LOG` and answers `gh api` from the JSON file in `PR_QUEUE_FIXTURE`.
- `ready.json` maps each API path (no query) to its list of pages. It is a PR that meets every condition. The test copies it and changes one thing per case.
- `../../pr-queue-edits.ts` holds the changes the test makes to `ready.json`.
- The stub serves page 1 unless the query (or a `page=` field) names another. An unknown path or page answers HTTP 404. Any command but `gh api` fails.
- In place of a response, `{"$calls": [a, b]}` answers the first call to that path with `a` and later ones with `b`. `{"$fail": {"stdout", "stderr", "status"}}` prints those and exits (status 1 by default).
