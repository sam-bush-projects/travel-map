---
status: approved # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
---

# template-sync: open a port issue in each project for every template PR

## Problem

The maintainer wants every change merged into this template applied to the projects that copied it (job-alerts and Portfolio), continuously. Today a human notices the gap, an agent diffs the repos by hand in a long thread, and the result lives in project notes outside the repos (`job-alerts-sync/`, `portfolio-sync/proposal.md`). Nothing records which template PRs a project has ported, so the gap is found late and rediscovered each time.

## Scope

**In:**

- A sync ledger, `docs/template-sync.md`, in each project that copies the template: the upstream repo, a `Since:` date, and one row per template PR with its outcome.
- `scripts/template-sync.mjs`, behind `pnpm template:sync`. Node built-ins only, GitHub through `gh api`, like `scripts/retro-collect.mjs`. It lists the template PRs merged since `Since:` that have no ledger row and no `template-sync` issue, and with `--open` opens one issue per PR.
- `.github/workflows/template-sync.yml`: runs the script daily and on `workflow_dispatch` in the project's own repo, with the project's own `GITHUB_TOKEN`. In the template itself there is no ledger, so it exits 0 with a notice.
- A `port-template` skill: an agent takes one `template-sync` issue and ports that one template PR, adapted to the project, through the project's own spec workflow. The port PR adds the ledger row and closes the issue.
- `AGENTS.md` (Commands, Skills, Architecture map), `docs/setup.md` (the label), the spec index.

**Out:** (each item says where it goes instead)

- Adding the workflow, script, skill and ledger to job-alerts and Portfolio → one port per repo, each with its own spec and thread in that repo. These are the first ports and are done by hand, from this spec.
- Starting an agent automatically from a new issue (Claude Code GitHub Action on `issues: opened`) → a later spec, once a few ports have run by hand. It needs `CLAUDE_CODE_OAUTH_TOKEN` in each project and spends subscription turns on every template PR.
- Applying template changes mechanically (patch, merge of a template remote) → not planned. The projects differ in language, package manager and branch name (Portfolio is npm, CommonJS and `master`), so every port is an adaptation.
- Syncing back from projects to the template → stays a retro task (`retro` skill).

## Behaviour

### Options considered

| Option                                                                                                    | Cross-repo token                                                                                                                            | Verdict                                                                                                        |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| A. **Push:** a workflow on the template's `main` opens an issue or PR in each project.                    | Yes. Portfolio is under `sbush92`, the others under `sam-bush-projects`; a fine-grained token has one owner, so two tokens or a GitHub App. | Rejected: a write secret in the template that every copy inherits, and a list of downstream repos to maintain. |
| B. **Pull:** a workflow in each project reads the template's merged PRs and opens issues in its own repo. | No. The template is public; reading it and writing the project's own issues need only `GITHUB_TOKEN`.                                       | **Recommended.** Any project copied from the template gets it for free.                                        |
| C. **Marker and ledger only:** each project records the last template PR it ported.                       | No.                                                                                                                                         | Part of B. On its own nothing tells anyone a port is due.                                                      |
| D. **Skill only:** an agent ports one change when a human asks.                                           | No.                                                                                                                                         | Part of B. On its own it is not continuous.                                                                    |

B uses a GitHub Actions schedule, not a Claude scheduled task, so it works although scheduled tasks are off in the project.

### Ledger (`docs/template-sync.md`, in each project)

```md
# Template sync

Upstream: sam-bush-projects/ai-bootstrap
Since: 2026-12-13

| Template PR | Status  | Port | Notes                            |
| ----------- | ------- | ---- | -------------------------------- |
| #38         | ported  | #52  |                                  |
| #40         | skipped |      | Template-only: bootstrap prompt. |
| #42         | adapted | #55  | `master` instead of `main`.      |
```

- `Since:` is a date (`YYYY-MM-DD`). Template PRs merged before it are out of scope: they were synced before the ledger existed.
- `Status` is one of `ported`, `adapted`, `skipped` (with a reason in Notes) or `pending` (an issue is open, the port is not merged).
- A template PR with a row is never reported again, whatever its status.

### `pnpm template:sync [--open] [--repo owner/name] [--ledger <path>] [--input <file.json>]`

- Reads the ledger (default `docs/template-sync.md`). No ledger: prints `template-sync: no ledger at <path>, nothing to do` and exits 0.
- Lists the upstream's PRs closed into its default branch with `merged_at` on or after `Since:` (`gh api repos/<upstream>/pulls?state=closed&base=<default>&sort=updated&direction=desc&per_page=100&page=N`). A merge updates a PR, so paging stops at the first full page last updated before `Since:`.
- Drops PRs with a ledger row, and PRs that already have an issue in `--repo` (default: `GITHUB_REPOSITORY` in Actions, else the `origin` remote) labelled `template-sync`, open or closed, whose title ends with `(<upstream>#<n>)`.
- Prints a Markdown list of the rest, oldest first: number, title, merge date, link. With nothing left it prints `template-sync: up to date with <upstream>`.
- With `--open`, opens one issue per PR left: title `Template sync: <PR title> (<upstream>#<n>)`, label `template-sync`, body with the link, the merge date, the changed files and the line `Port it with the port-template skill.`
- `--input` reads the same data from JSON and never calls the network (tests).
- Errors (bad ledger, unknown flag, `gh` failure): one `template-sync:` line on stderr, exit 1. A bad ledger opens no issue.

### Workflow (`.github/workflows/template-sync.yml`)

- `on: schedule` (daily, 14:00 UTC) and `workflow_dispatch`.
- `permissions: contents: read, issues: write`. `GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}`; no other secret.
- `actions/checkout@v7`, `actions/setup-node` from `.nvmrc`, then `node scripts/template-sync.mjs --open`. No `pnpm install`.
- `timeout-minutes: 10`, and a `concurrency` group, so a manual run and the scheduled one never open the same issue twice.

### `port-template` skill

1. Read the issue and the template PR (`gh api repos/<upstream>/pulls/<n>` and `/files`), and the project's `AGENTS.md`.
2. Decide: **port** (applies as is), **adapt** (applies with project changes) or **skip** (template-only, or the project already has it). A skip still adds a ledger row, in a PR of its own or the next port's.
3. A port or adaptation that changes behaviour goes through the project's `write-spec`, as the existing sync specs did. A docs-only or one-line change can go straight to `open-pr`.
4. The port PR adds or updates the ledger row and says `Closes #<issue>` and `Template: <upstream>#<n>`.
5. One template PR per port PR. A template spec with several slices is ported slice by slice, one issue each.

## Acceptance criteria

Test file: `packages/harness/test/template-sync.test.ts` (override per criterion).

- **AC-1:** Given a ledger with `Since: 2026-12-13` and rows for #38 and #40, and input with PRs #37 (merged 2026-12-12), #38, #40 and #41, when `template-sync` runs without `--open`, then it prints only #41 with its title, date and link, exits 0 and makes no `gh` write.
- **AC-2:** Given the same input plus an existing closed `template-sync` issue titled `… (sam-bush-projects/ai-bootstrap#41)` and a new PR #43, when it runs with `--open` against a fake `gh`, then it creates exactly one issue, for #43, with the label `template-sync` and the title format above. With nothing left, it prints `template-sync: up to date with sam-bush-projects/ai-bootstrap` and creates none.
- **AC-3:** Given no ledger file, when it runs with `--open`, then it prints `template-sync: no ledger at docs/template-sync.md, nothing to do`, exits 0 and calls no `gh`.
- **AC-4:** Given a ledger with no `Upstream:` line, a `Since:` that is not a date, or an unknown status, or a `gh` call that fails, when it runs, then it prints one `template-sync:` line on stderr naming the problem, exits 1 and creates no issue.
- **AC-5:** Given `.github/workflows/template-sync.yml`, when the test reads it, then it triggers on `schedule` and `workflow_dispatch`, sets `issues: write` and `contents: read` only, uses `actions/checkout@v7` or later, uses no secret but `GITHUB_TOKEN`, sets `timeout-minutes` and runs `scripts/template-sync.mjs --open`.
- **AC-6:** Given `.claude/skills/port-template/SKILL.md`, when `skills.test.ts` reads it, then it has the five skill sections, and its Steps name the ledger, `Closes #`, `Template:` and one template PR per port PR. Test file: `packages/harness/test/skills.test.ts`.
- **AC-7:** Given `AGENTS.md`, when the test reads it, then Commands lists `pnpm template:sync`, the Skills table lists `port-template`, and the Architecture map lists the script, the workflow and the ledger.
- **AC-8 (live procedure):** After job-alerts' port merges, the maintainer runs `gh workflow run template-sync.yml -R sam-bush-projects/job-alerts`, then `gh issue list -R sam-bush-projects/job-alerts --label template-sync --state all`. The list has one issue per template PR merged since the ledger's `Since:` without a ledger row, and a second run adds none. Results recorded below.

## Slices

| #   | ACs              | What ships                                                                                                     | Est. core lines |
| --- | ---------------- | -------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-3, AC-4 | Walking skeleton: the ledger format and `pnpm template:sync`, which reads the template and lists unported PRs. | 360             |
| 2   | AC-2, AC-5       | `--open` opens the issues, and the daily workflow runs it (a no-op in the template).                           | 170             |
| 3   | AC-6, AC-7, AC-8 | The `port-template` skill, `AGENTS.md` and `docs/setup.md` rows; live check after job-alerts adopts it.        | 150             |

## Open questions

- How often should the workflow run? → default: daily at 14:00 UTC (7 AM in Denver), plus `workflow_dispatch` for "now".
- What `Since:` does each project's ledger start with? → default: the date of its last full sync (2026-12-13 for Portfolio, per `portfolio-sync/proposal.md`; job-alerts' date is found in its port), with a row for each template PR already ported and the rest left to the workflow to report.
- Should a `skipped` template PR need a PR in the project? → default: yes, a one-line ledger PR (or a row in the next port PR), so every outcome is reviewed.
- Should a new issue start an agent by itself? → default: no, not in this spec (see Out). Sam starts a thread per issue.

## Decisions

Product-owner decisions, dated.

- 2026-12-17: Sam approved the spec as drafted (decision card in the project thread): the pull model (option B), with the default answer to every open question (daily at 14:00 UTC plus `workflow_dispatch`; each ledger starts at its last full sync; a skip gets a reviewed ledger row; no agent starts by itself).
- 2026-12-17: Slice 1 measured 665 core lines with the spec in it, over the 600 cap. Sam chose to land the spec in its own PR and the code in a second. The code alone (about 520 lines) is still over the 400-line slice budget, so the old slice 1 is split in two: listing first, then `--open` and the workflow.

## Dependencies

- `learning-loop` (implemented): the `gh api` script pattern and `--input` fixtures of `retro-collect.mjs`.
- `skills` (implemented): the skill sections `skills.test.ts` checks.

Human setup, per project, once (a `docs/setup.md` row in that project):

```sh
gh label create template-sync -R <owner>/<repo>
```

Risks: GitHub turns off scheduled workflows in a public repo after 60 days with no activity; `workflow_dispatch` still works, and `setup:check` can report the workflow state in a later change.

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.
