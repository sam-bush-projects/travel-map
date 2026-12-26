# setup-check fixtures

Hand-written inputs for `scripts/setup-check.mjs`. Written on 2026-12-13 for `docs/specs/setup-check.md` (AC-1 to AC-5), and on 2026-12-26 for AC-8. Nothing here was fetched from GitHub. The repository is the made-up `o/r`; the shapes follow the GitHub REST responses `gh api` returns.

## Fake `gh`

`gh.mjs` stands in for `gh`. The test writes a `gh` shell wrapper into a temp directory that runs it with node, and puts only that directory on `PATH`. `SETUP_CHECK_FIXTURE` names the scenario directory.

- `gh api <path>` prints `<scenario>/<file>.json`. `<file>` is the path without a leading `/` or query string, with each `/` replaced by `__`: `repos/o/r/rulesets/1` → `repos__o__r__rulesets__1.json`. Flags such as `--paginate` and `-H <value>` are skipped. `--jq` is not applied.
- A path with no file prints `gh: Not Found (HTTP 404)` on stderr and exits 1. `_errors.json` maps a file name (without `.json`) to another status, such as 403.
- `gh auth status` exits 0. Any other command exits 1.

The script calls:

| Call                                               | File                                                                             |
| -------------------------------------------------- | -------------------------------------------------------------------------------- |
| `gh api repos/o/r`                                 | `repos__o__r.json`                                                               |
| `gh api repos/o/r/rulesets`                        | `repos__o__r__rulesets.json` (summaries, no rules)                               |
| `gh api repos/o/r/rulesets/<id>`                   | `repos__o__r__rulesets__<id>.json`                                               |
| `gh api repos/o/r/labels`                          | `repos__o__r__labels.json`                                                       |
| `gh api repos/o/r/rules/branches/main`             | `repos__o__r__rules__branches__main.json` (`[]` unless the scenario is for AC-8) |
| `gh api repos/o/r/actions/workflows/ai-review.yml` | `repos__o__r__actions__workflows__ai-review.yml.json`                            |

## Scenarios (`scenarios/`)

| Scenario                  | What differs from `all-ok`                                                                                  | Criteria   |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------- |
| `all-ok`                  | Nothing. Ruleset 1 matches `docs/github/ruleset-main.json`, plus GitHub's extra parameter keys (see below). | AC-1, AC-4 |
| `ui-ruleset`              | Ruleset 7 only: `deletion` and `non_fast_forward`, bypass actor `RepositoryRole` 5 (admin), mode `always`.  | AC-2       |
| `secret-scanning-off`     | `secret_scanning.status` is `disabled`; push protection still `enabled`.                                    | AC-3       |
| `not-template`            | `is_template: false`.                                                                                       | AC-3       |
| `no-retro-label`          | Labels `bug` and `ai-review`, no `retro`.                                                                   | AC-3       |
| `all-three-off`           | Secret scanning `disabled`, `is_template: false` and no `retro` label, together.                            | AC-3       |
| `queue-auto-merge-on`     | `main` has a `merge_queue` rule and `allow_auto_merge` is `true`.                                           | AC-8       |
| `queue-auto-merge-off`    | The same rule, with `allow_auto_merge: false`.                                                              | AC-8       |
| `no-queue-auto-merge-off` | `allow_auto_merge: false` and no `merge_queue` rule.                                                        | AC-8       |
| `forbidden-repo`          | `repos/o/r` answers HTTP 403.                                                                               | AC-5       |
| `forbidden-rulesets`      | `repos/o/r/rulesets` answers HTTP 403.                                                                      | AC-5       |
| `forbidden-branch-rules`  | `repos/o/r/rules/branches/main` answers HTTP 403.                                                           | AC-5       |

In every scenario the `ai-review` workflow is `disabled_manually`.

`all-ok`'s ruleset has parameter keys the file does not set: `allowed_merge_methods` and `automatic_copilot_code_review_enabled` on `pull_request`, `do_not_enforce_on_create` on `required_status_checks`. The check compares only the keys the file sets, so these must not fail it.

## Spec indexes (`spec-index/`)

The test copies one to `docs/specs/README.md` in its temp tree.

| File              | What it is                                                                       | Criteria |
| ----------------- | -------------------------------------------------------------------------------- | -------- |
| `none-pending.md` | Two rows, none `pending`.                                                        | AC-1     |
| `two-pending.md`  | Five rows; `beta-layer` and `delta-layer` have `pending` statuses, others don't. | AC-4     |
