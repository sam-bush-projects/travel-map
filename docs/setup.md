# Human setup ledger

Every step only a human can do, in one place. An agent never does these steps; it gives the command, and after the human runs it, checks the result with the Verify command and updates this file.

- A PR that needs a new human step adds a row here, as well as listing it under Risks.
- State is as last verified. Update the date when you check.
- `pnpm setup:check --no-template` checks the repository settings below (ruleset, secret scanning, labels, auto-merge) and lists pending live procedures. Run it where `gh` is signed in; the sandbox hides `GH_TOKEN`.

## Repository settings

Last verified 2026-12-26 for `sam-bush-projects/travel-map`: `pnpm setup:check --no-template` (5 ok, 0 fail) for the ruleset, secret scanning, push protection, `retro` and auto-merge. Again on 2026-12-28: 4 ok, 1 fail, the ruleset, until `pr-title` is required (row below). Verified 2026-12-25: the repository label list for the other labels, and the merge queue row's Verify command for the queue.

| Step                                                                       | Command (human)                                                                                                                                                                                                                                | Verify (anyone)                                                                                                                                                                          | State                                                                  |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Apply the `main` ruleset from the file                                     | No ruleset yet: `gh api -X POST repos/sam-bush-projects/travel-map/rulesets --input docs/github/ruleset-main.json`. One made in the UI: `gh api -X PUT repos/sam-bush-projects/travel-map/rulesets/<id> --input docs/github/ruleset-main.json` | `gh api repos/sam-bush-projects/travel-map/rulesets/<id> --jq '[.rules[].type], .bypass_actors'` lists `deletion`, `non_fast_forward`, `pull_request`, `required_status_checks` and `[]` | done 2026-12-25 (ruleset 30527275)                                     |
| Require `pr-title` in the live `main` ruleset, after `pr-title.yml` merges | Run the command under "Require `pr-title`" below (ruleset 30527275). Or in the UI: Settings, Rules, `main`, Require status checks, add `pr-title`                                                                                              | `gh api repos/{owner}/{repo}/rules/branches/main --jq '.[].parameters.required_status_checks[]?.context'` prints `check` and `pr-title`                                                  | pending (Sam chose to require it 2026-12-27; still missing 2026-12-28) |
| Secret scanning and push protection                                        | `gh api -X PATCH repos/sam-bush-projects/travel-map -f "security_and_analysis[secret_scanning][status]=enabled" -f "security_and_analysis[secret_scanning_push_protection][status]=enabled"`                                                   | `gh api repos/sam-bush-projects/travel-map --jq .security_and_analysis` shows both `enabled`                                                                                             | done 2026-12-25                                                        |
| `retro` label                                                              | `gh label create retro`                                                                                                                                                                                                                        | `gh label list --search retro`                                                                                                                                                           | done 2026-12-25                                                        |
| `template-sync` label                                                      | `gh label create template-sync -R sam-bush-projects/travel-map`                                                                                                                                                                                | `gh label list -R sam-bush-projects/travel-map --search template-sync`                                                                                                                   | done 2026-12-25                                                        |
| CI AI reviewer (optional, costs your plan)                                 | `claude setup-token`, then `gh secret set CLAUDE_CODE_OAUTH_TOKEN`; `gh label create ai-review`; `gh workflow enable ai-review.yml`                                                                                                            | `gh secret list` names the secret; `gh workflow list` shows `ai-review` active                                                                                                           | off, optional                                                          |
| Merge queue (optional, org-owned repos)                                    | `gh api -X POST repos/{owner}/{repo}/rulesets --input docs/github/ruleset-merge-queue.json`, only if the queue is off. Read the merge queue notes below first                                                                                  | `gh api repos/{owner}/{repo}/rules/branches/main --jq '.[].type'` lists `merge_queue`                                                                                                    | on 2026-12-25, see notes below                                         |
| Allow auto-merge, if the merge queue is on                                 | `gh api -X PATCH repos/{owner}/{repo} -F allow_auto_merge=true`. Without it GitHub refuses `pnpm pr:queue`, even with the queue on                                                                                                             | `gh api repos/{owner}/{repo} --jq .allow_auto_merge` prints `true`                                                                                                                       | done (seen 2026-12-26)                                                 |
| Claude credential for `conflict-autofix`                                   | `claude setup-token`, then `gh secret set CLAUDE_CODE_OAUTH_TOKEN` and paste the token (the CI AI reviewer uses the same secret)                                                                                                               | `gh secret list` names it                                                                                                                                                                | pending                                                                |
| Claude GitHub App for `conflict-autofix`                                   | Install https://github.com/apps/claude on the repository                                                                                                                                                                                       | The repository is listed in the app's installation settings                                                                                                                              | pending                                                                |
| `conflict-autofix` labels                                                  | `gh label create conflict-autofix-failed`; `gh label create no-conflict-autofix`                                                                                                                                                               | `gh label list` shows both (`--search conflict-autofix` misses one)                                                                                                                      | done 2026-12-25                                                        |

Use the ruleset file, not the GitHub UI. The UI is easy to leave half-saved, and the file is what pr-loop AC-9 tests.

Require `pr-title` (adds the check to the live rules, so the `merge_queue` rule stays; safe to run twice):

```sh
gh api repos/{owner}/{repo}/rulesets/30527275 |
  jq '{name, target, enforcement, conditions, bypass_actors, rules} |
    (.rules[] | select(.type == "required_status_checks").parameters.required_status_checks) |=
      if any(.context == "pr-title") then . else . + [{"context": "pr-title"}] end' |
  gh api -X PUT repos/{owner}/{repo}/rulesets/30527275 --input -
```

A PR opened before `pr-title.yml` merged may wait for the check: edit its title to start it. Until the check is added, `pnpm setup:check` fails on `ruleset`: the file asks for more than the live rules have.

Merge queue notes:

- The queue is on here since 2026-12-25, as a `merge_queue` rule inside the `main` ruleset (30527275), with a 60-minute check timeout. It needs an org-owned repository, which this is.
- Don't `PUT` `ruleset-main.json` over the `main` ruleset while the queue is on: the file has no queue rule, so it turns the queue off. To add one check, use the Require `pr-title` command above as the pattern.
- Don't apply `ruleset-merge-queue.json` while the queue is on. It sets a 15-minute check timeout, the same as the CI job timeout, so a slow or late-starting run can drop a PR from the queue. If the queue is off and you want to turn it on with the file, consider raising the timeout first.
- To turn the queue off, remove the `merge_queue` rule from the `main` ruleset, for example with the `PUT` in the ruleset row above. If it was applied from `ruleset-merge-queue.json` instead, delete that ruleset: `gh api -X DELETE repos/{owner}/{repo}/rulesets/<id>`.

## Publishing the site

Spec: `docs/specs/public-launch.md`. Do both rows **before** slice 1 merges. First, in Cloudflare, make an API token from the "Edit Cloudflare Workers" template, limited to this account and the `samuelbush.me` zone.

| Step                                                                                                               | Command (human)                                                   | Verify (anyone)                                                                                                                                                                                                                                                                | State   |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| `production` environment, only for `main`, with variable `CLOUDFLARE_ACCOUNT_ID` and secret `CLOUDFLARE_API_TOKEN` | Run the commands under this table. The last two ask for the value | `gh api repos/sam-bush-projects/travel-map/environments/production/deployment-branch-policies --jq '.branch_policies[].name'` prints `main`; `gh variable list --env production` and `gh secret list --env production` (each with `-R sam-bush-projects/travel-map`) name them | pending |
| Network Error Logging and automatic Web Analytics off for the `samuelbush.me` zone                                 | In Cloudflare, turn each off if it is on                          | The `public-launch` AC-5 `curl` shows no `nel` or `report-to`; `curl -s https://travel-map.samuelbush.me/` has no `cloudflareinsights`                                                                                                                                         | pending |

```sh
R=repos/sam-bush-projects/travel-map/environments/production
echo '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' | gh api -X PUT "$R" --input -
gh api -X POST "$R/deployment-branch-policies" -f name=main
gh variable set CLOUDFLARE_ACCOUNT_ID --env production -R sam-bush-projects/travel-map
gh secret set CLOUDFLARE_API_TOKEN --env production -R sam-bush-projects/travel-map
```

## Machines and sessions

| Step                                               | Command (human)                                                                                                                                                                                                                                                                                                                              | Verify                                                                         | State                                                                              |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Node 26                                            | None on the `claude` VM. Cloud threads start on Node 22. In each: `. /opt/nvm/nvm.sh --no-use && nvm install 26`, then `npm i -g` the pnpm version in `packageManager`, and link both into `~/.local/bin`, which is ahead of Node 22 on the agent's `PATH`. To stop repeating it, put those commands in the cloud environment's setup script | `node -v` prints `v26.`                                                        | done on the `claude` VM (2026-12-26, v26.15.0); needed in each cloud thread        |
| Node and pnpm on the bare `PATH` (pre-commit hook) | Link `node` and `pnpm` into `~/.local/bin`, or point `SIMPLE_GIT_HOOKS_RC` at a file that exports `PATH`                                                                                                                                                                                                                                     | `env -i PATH=/usr/bin:/bin sh -c 'command -v pnpm'` (or commit a no-op change) | set up on the `claude` VM for the template; verify there for this repo             |
| Sandbox dependencies (Linux)                       | `sudo apt-get install -y bubblewrap socat`                                                                                                                                                                                                                                                                                                   | `command -v bwrap socat`                                                       | done 2026-12-25 on the `claude` VM                                                 |
| Ubuntu 24.04+: let `bwrap` create user namespaces  | Give `bwrap` an AppArmor profile with `userns` (Ubuntu's [user namespace restriction](https://discourse.ubuntu.com/t/understanding-apparmor-user-namespace-restriction/58007))                                                                                                                                                               | In a sandboxed Claude session, `git status` works                              | done 2026-12-25 on the `claude` VM                                                 |
| Cloud environment, single-repo sessions            | Add `apt-get install -y bubblewrap socat` to the environment's setup script                                                                                                                                                                                                                                                                  | A new cloud session on `main` starts                                           | not needed for claude.ai project threads, which don't load `.claude/settings.json` |
| GitHub MCP token                                   | `read -rs GITHUB_MCP_PAT && export GITHUB_MCP_PAT` in the shell that starts Claude Code (scopes: GitHub MCP token, below)                                                                                                                                                                                                                    | `/mcp` in Claude Code shows `github` connected                                 | pending: the token covers one repository, so this one needs its own                |
| Remove an unexpected `.claude/settings.local.json` | Delete it if you didn't create it: it can auto-approve MCP servers                                                                                                                                                                                                                                                                           | `ls .claude/settings.local.json` fails                                         | check on each machine                                                              |

Status line: the project `statusLine` replaces your own. To keep yours, set `statusLine` in `.claude/settings.local.json`; you lose the usage warning unless your script pipes its stdin to `.claude/hooks/run.sh statusline`.

## GitHub MCP token

- A fine-grained personal access token, for this repository only, with read-only permissions: Metadata, Contents, Issues, Pull requests, Actions.
- Load it into the shell that starts Claude Code:

  ```sh
  read -rs GITHUB_MCP_PAT && export GITHUB_MCP_PAT
  ```

- Never put the token in a file: not `.mcp.json`, not a dotfile, not `~/.bashrc`, not shell history.
- One exception (product owner, 2026-12-13): a token file outside every repo, such as `~/.config/claude-mcp/github-token`, read by a `claude` shell function at launch. It needs `chmod 600`, and the human's `~/.claude/settings.json` must deny reading it:

  ```json
  {
    "permissions": { "deny": ["Read(~/.config/claude-mcp/**)"] },
    "sandbox": { "filesystem": { "denyRead": ["~/.config/claude-mcp/"] } }
  }
  ```

  Excluded commands (`gh`, `git push`, …) run outside the sandbox and can still read it.

- Without `GITHUB_MCP_PAT` the server does not connect; the rest of the session works. Cloud sessions have no token and use `gh` as before.

## Pending live procedures

These rows came with the template. They prove the harness itself, and `sam-bush-projects/ai-bootstrap` tracks them, so dates and PR numbers here are the template's. None blocks product work. New specs in this repo add their own rows.

| Spec                   | Criterion   | Needs                                                                        | State                                               |
| ---------------------- | ----------- | ---------------------------------------------------------------------------- | --------------------------------------------------- |
| hooks                  | AC-13       | A local session on `main` with the hooks loaded                              | done 2026-12-13                                     |
| mcp                    | AC-6        | A local session with `GITHUB_MCP_PAT` set                                    | done 2026-12-13                                     |
| pr-loop                | AC-8 case 4 | The CI reviewer turned on (row above)                                        | pending; skip while the reviewer is off             |
| pr-loop                | AC-9        | The ruleset applied from the file                                            | done 2026-12-13                                     |
| guardrails             | AC-9        | A local sandboxed session (the `claude` VM)                                  | done 2026-12-13 except step 8 (pending)             |
| guardrails             | AC-10       | Secret scanning and push protection on                                       | done 2026-12-13                                     |
| learning-loop          | AC-11       | `retro` label, `gh workflow run retro.yml`                                   | done 2026-12-13                                     |
| learning-loop          | AC-12       | A retro run with the `retro` skill                                           | done 2026-12-13 (`docs/retros/2026-W50.md`, PR #19) |
| setup-check            | AC-7        | `pnpm setup:check` where `gh` is signed in, after merge                      | done 2026-12-13: 5 ok, 0 fail, exit 0               |
| vertical-slices        | AC-12       | `pnpm retro:collect` where `gh` is signed in, after merge                    | failed 2026-12-16 (PR 24 at 441 core lines)         |
| pre-push-review        | AC-10       | A local session on the `claude` VM with the hooks loaded                     | done 2026-12-16                                     |
| agent-commits          | AC-5        | `pnpm retro:collect` after merge, `gh` signed in                             | done 2026-12-16                                     |
| merge-main-before-push | AC-5        | A local session on the `claude` VM with the hooks loaded, after merge        | pending                                             |
| session-per-slice      | AC-7        | Next spec's 2+ slices, each in a new session, after merge                    | pending                                             |
| cross-pr-conflicts     | AC-6        | Two open PRs that conflict, `pr-conflicts` workflow run, after merge         | pending                                             |
| cross-pr-conflicts     | AC-8        | The queue on (row above) and two scratch PRs, after merge                    | pending                                             |
| conflict-autofix       | AC-5        | The `conflict-autofix` rows above, then scratch PRs, after merge             | done 2026-12-23                                     |
| agent-setup            | AC-4        | `curl` of the raw `bootstrap.md` URL, after merge                            | done 2026-12-17                                     |
| agent-setup            | AC-5        | A fresh Claude Code session in an empty folder                               | done 2026-12-17                                     |
| template-sync          | AC-8        | job-alerts' port merged and its `template-sync` label (row above)            | pending                                             |
| model-selection        | AC-5        | One slice built in a local session on Opus, after slice 1 merges             | pending                                             |
| agent-queue            | AC-7        | A green PR the human asked to queue, in a cloud thread; the same for a draft | done 2026-12-23 (PRs 76, 79 and 82)                 |
| context-budget         | AC-5        | Read `merge-guard.mjs`; an `InstructionsLoaded` hook logs `hooks.md`         | done 2026-12-23 (container hook log, cloud thread)  |
| grill-me               | AC-5        | `/grill-me <idea>` with a real idea in Claude Code in this repo, after merge | pending                                             |
| review-verdicts        | AC-5        | A scratch branch with an unsafe workflow; start at `open-pr` step 7          | pending                                             |
| review-verdicts        | AC-10       | Remove, then restore, the `Reviewer (in session)` line of an open PR         | done 2026-12-26 (PR 13)                             |
| review-verdicts        | AC-13       | CI reviewer on; a human labels `ai-review` a PR that breaks a criterion      | pending                                             |
| refactor-step          | AC-8        | The next slice built with `/implement-spec`, after slice 1 merges            | done 2026-12-26                                     |
| approval-rules         | AC-5        | The next approved spec built in a cloud thread, after merge                  | pending                                             |
| replay-prototype       | AC-11       | The owner's phone, the prototype link with `?fps=1` added, after merge       | done 2026-12-26 (60 fps, counter always on)         |
| retro-collect-accuracy | AC-5        | `pnpm retro:collect --since 2026-12-25` after merge, `gh` signed in          | done 2026-12-27                                     |
| commit-conventions     | AC-7        | `pr-title` required (row above); a human opens a draft PR with a bad title   | pending                                             |
| usage-handoff          | AC-6        | Trusted local Pro or Max session, after merge; `check` fails at 1: restore   | pending                                             |
| timeline-import        | AC-12       | The owner's phone and the private preview, after merge                       | done 2026-12-28 (iPhone, 59 fps)                    |
| public-launch          | AC-5        | The merged site, the rows under Publishing the site, and the owner's phone   | pending                                             |
| retro-collect-week     | AC-5        | `pnpm retro:collect --since 2026-12-21 --until 2026-12-27` after merge       | pending                                             |

## Private preview page

For trying a change on the owner's phone. Its link is not kept in the repo. The owner never sends their Timeline file: they say what the page shows.

Making the preview (an agent, from a copy of `packages/web`, never committed):

1. Hide the links to the other region and the privacy page: the preview is one page only.
2. Force `wantsFps` to `true` in `src/controls.ts`.
3. Build with `base: "./"` and fixed asset names.
4. Publish `dist/` as a private page.
