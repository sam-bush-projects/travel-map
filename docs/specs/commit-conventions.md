---
status: implemented # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
---

# commit-conventions: conventional commit subjects and PR titles, checked

## Problem

The template has no rule for commit subjects or PR titles. `open-pr` asks for `<Imperative summary>` in step 5 (commit) and step 8 (PR title), so every ai-bootstrap PR since the first is sentence case ("Add the template-sync spec…"). Template sync then copies that style into the projects: Portfolio requires a `feat:`/`fix:` prefix on commits but not on PR titles, and its ports #191 and #193 took the template PR's title word for word. job-alerts follows conventional commits by habit only; no file says so. Nothing checks the format anywhere, so it holds only while an agent happens to follow it. The maintainer, and every project that copies the template, needs one written rule and a check that fails when it is broken.

## Scope

**In:**

- One rule, in one domain module: `scripts/commit-subject.mjs` exports `checkSubject(subject, kind)`, `kind` `commit` or `title`. Node built-ins only.
- A `commit-msg` git hook (through `simple-git-hooks`) that runs the module on every commit message.
- A `pr-title` CI workflow that runs the module on the PR title, and the `main` ruleset file requiring it.
- The rule written into `AGENTS.md` Conventions and `open-pr` steps 5 and 8.
- The retro collector's `follow-up` flag (`scripts/retro-collect.mjs`) still finds `Record …` titles once they carry a `<type>(<scope>): ` prefix.

**Out:** (each item says where it goes instead)

- Porting to job-alerts and Portfolio → `template-sync`, one port PR per project after this merges.
- Rewriting past commit messages or PR titles → never; history stays as it is.
- Checking commit bodies, trailers or scope names against a list → not needed; only the subject line is checked.
- Generating changelogs or versions from commits → no consumer yet.
- Applying the ruleset on GitHub → a human step (`docs/setup.md`).

## Behaviour

**The rule.** A commit subject (first non-comment, non-blank line of the message) or a PR title matches:

```text
<type>[(<scope>)][!]: <summary>
```

- `type` is one of `feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `ci`, `build`, `perf`, `style`, `revert`.
- `scope` is optional: lowercase letters, digits and `-`, in parentheses.
- One space after the colon, then a summary that is not empty.
- A commit subject is at most 72 characters. A PR title is at most 100, so it has room for the slice suffix (job-alerts titles such as `feat(harness): slice:size, open-pr stop and reviewer slice check (vertical-slices 3/4)` run to 86).

Exempt for commit messages only, because git writes them: subjects starting `Merge ` (merge commits), `Revert "` (`git revert`), and `fixup! `, `squash! `, `amend! ` (autosquash). Exempt subjects skip every rule, the length included. A PR title gets no exemption.

The subject is the first line that is not blank and does not start with `#` (git's default comment character). A custom `core.commentChar` or `--cleanup=verbatim` is not handled.

**`checkSubject(subject, kind)`**, with `kind` `commit` or `title`, returns `{ ok: true }` or `{ ok: false, reason }`. The reason names the broken rule and, for a bad type, lists the allowed types.

**CLI.** `node scripts/commit-subject.mjs --file <path>` reads a commit message file; `--title <text>` checks a PR title. Exit 0 on a pass. On a fail, exit 1 with one stderr line: `commit-subject: <reason>: "<subject>"`. A missing or unreadable argument is exit 2 with a `commit-subject:` usage line.

**Hook.** `package.json` `simple-git-hooks` gets `"commit-msg": "node scripts/commit-subject.mjs --file \"$1\""`. `pnpm install` installs it, like the pre-commit hook. A bad subject stops the commit before it is made.

**CI.** `.github/workflows/pr-title.yml`, job `pr-title`, runs on `pull_request` (`opened`, `edited`, `synchronize`, `reopened`). It passes the title through an `env` variable, never by `${{ }}` inside `run` (a title is untrusted text). It needs no install: `actions/checkout@v7` (SHA-256 repo), then `node scripts/commit-subject.mjs --title "$PR_TITLE"`. On `merge_group` it passes without checking, so a merge queue never waits on it. Timeout 5 minutes.

**Docs.** `AGENTS.md` Conventions gets one line naming the format and the module. `open-pr` step 5's message and step 8's `title=` show `<type>(<scope>): <summary>`, with an example such as `feat(harness): check PR titles (commit-conventions 2/2)`. `AGENTS.md` Learning loop's `follow-up` line names the new match. The `pr-title` job runs no agent, so it gets no `AGENTS.md` Limits row (like the retro job).

**Retro.** The collector's `follow-up` flag matches `record` at the start of the title or right after a `<type>[(<scope>)][!]: ` prefix, so `docs(specs): record pr-loop AC-9` is still flagged.

## Acceptance criteria

- **AC-1:** Given `checkSubject` with kind `commit`, when it gets `feat: add x`, `fix(harness): y`, `feat!: drop z`, `docs(specs): w (slug 1/2)`, `Merge branch 'main' into x`, `Revert "feat: x"` or `fixup! feat: x`, then each returns `{ ok: true }`. — `packages/harness/test/commit-subject.test.ts`
- **AC-2:** Given `checkSubject`, when it gets (kind `commit`) `Add the template-sync spec`, `feat:no space`, `feature: x`, `feat: ` or a valid-looking commit subject of 73 characters, then each returns `ok: false` with a reason naming the rule; the `feature` reason lists the allowed types. With kind `title`, `Merge my changes` and `fixup! feat: x` also return `ok: false`, a title of 100 characters passes and one of 101 fails. — `packages/harness/test/commit-subject.test.ts`
- **AC-3:** Given the CLI run with `env: cleanEnv()`, when `--file` points at a message whose first lines are `#` comments and blanks and whose first real line is bad, then it exits 1 with one stderr line starting `commit-subject:`; a good message exits 0; `--title` behaves the same; no argument, or a `--file` path that can't be read, exits 2. — `packages/harness/test/commit-subject.test.ts`
- **AC-4:** Given the repo files, then `package.json` `simple-git-hooks` has a `commit-msg` entry running `scripts/commit-subject.mjs --file`, `AGENTS.md` Conventions names the format, `AGENTS.md` Learning loop describes the `follow-up` match after a type prefix, and `open-pr` steps 5 and 8 show `<type>(<scope>): <summary>` and no `<Imperative summary>`. — `packages/harness/test/commit-subject.test.ts`, `packages/harness/test/skills.test.ts`
- **AC-5:** Given `.github/workflows/pr-title.yml`, then it triggers on `pull_request` with `edited` among its types and on `merge_group`, has a job `pr-title` with `timeout-minutes: 5`, passes the title through `env`, and no `run` step contains `github.event.pull_request.title`. — `packages/harness/test/pr-title-workflow.test.ts`
- **AC-6:** Given `docs/github/ruleset-main.json`, then its required status checks are `check` and `pr-title`; and `docs/setup.md` has a pending row to re-apply the ruleset. — `packages/harness/test/pr-title-workflow.test.ts`
- **AC-7 (live procedure):** After merge and after the human re-applies the ruleset, a human opens a draft PR titled `Try a bad title`. The `pr-title` check fails with `commit-subject: … "Try a bad title"`. The human edits the title to `chore: try a good title`; the check re-runs and passes. Then the PR is closed. Results recorded below.
- **AC-8:** Given a `week.json`-style fixture with PRs titled `Record x`, `docs(specs): record x` and `docs: add a record type`, when the collector runs, then the first two are flagged `follow-up` and the third is not. — `packages/harness/test/retro-collect.test.ts`

## Slices

| #   | ACs                          | What ships                                                                                                                                | Est. core lines |
| --- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-8 | Walking skeleton: the rule module and CLI, the `commit-msg` hook, the rule in `AGENTS.md` and `open-pr`, and the retro `follow-up` match. | 220             |
| 2   | AC-5, AC-6, AC-7             | The `pr-title` workflow on the same module, the ruleset requiring it and the setup row.                                                   | 120             |

Slice 1 stays one slice: the hook and the docs only call the module, so split off they would be pass-through slices. The retro match is a few lines that only matter once titles carry the prefix, so it ships with the rule.

## Open questions

Each has a default answer that applies if nobody answers.

- Which types are allowed? → default: the eleven above (the Conventional Commits / commitlint `config-conventional` set). Option: a shorter list (`feat`, `fix`, `docs`, `chore`).
- Should `pr-title` be a required check? → default: yes, added to the ruleset file; a human re-applies it. Option: advisory only, which Portfolio's drift shows is not enough.
- Should the summary's case be checked (lowercase first letter)? → default: no. Both job-alerts and Portfolio use lowercase today; checking it adds failures without fixing a real problem.
- Should the PR title carry the slice, like job-alerts' `(vertical-slices 3/4)`? → default: yes as the `open-pr` example, not checked. The PR body's `Slice:` line stays the checked source.
- Use a dependency (commitlint) instead of a script? → default: no. A 40-line built-ins module keeps the template dependency-light and runs in CI with no install.

## Decisions

Product-owner decisions, dated.

- 2026-12-17: write this spec as a rule plus a check (commit-msg hook and CI PR-title check), then port it to job-alerts and Portfolio.
- 2026-12-17: approved with every default: the eleven Conventional Commits types; `pr-title` is a required check in the ruleset file; the summary's case is not checked; the slice suffix is an `open-pr` example, not checked; a built-ins script, not commitlint.
- 2026-12-17: before the PR, the in-session review's should-fix findings were folded in: exemptions apply to commits only, the `pr-title` job gets no Limits row, and the retro `follow-up` flag keeps working (AC-8). A second review round added: PR titles may run to 100 characters, exempt commit subjects skip the length rule, and `AGENTS.md` Learning loop's `follow-up` line is updated.

## Dependencies

- `fast-feedback` (`simple-git-hooks`, the pre-commit hook).
- `pr-loop` (the ruleset file and `open-pr`).
- `template-sync` for the ports.

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.

- **AC-7, 2026-12-30: passed**, on PR 106, a scratch draft PR. Sam had added `pr-title` to the live `main` ruleset (`pnpm setup:check --no-template`: 5 ok, 0 fail). A cloud thread opened, retitled and closed the PR, not a human.
  - **Bad title:** `Try a bad title` failed the [first `pr-title` run](https://github.com/sam-bush-projects/travel-map/actions/runs/52810454420) with `commit-subject: the format is <type>[(<scope>)][!]: <summary>, with one space after the colon and a summary that is not empty: "Try a bad title"`.
  - **Good title:** the edit to `chore: try a good title` started a [new run](https://github.com/sam-bush-projects/travel-map/actions/runs/52810524096) on the same commit, with no push. It passed. Then the PR was closed.
