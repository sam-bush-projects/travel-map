---
status: implemented
phase: harness
packages: [root, harness]
---

# mcp: read-only GitHub server in `.mcp.json`

Covers harness Layer 8.

## Problem

Agents guess about the state of issues, pull requests and CI runs, or read it through ad-hoc `gh api` calls with whatever rights the human's `gh` login has. A connected tool lets the agent check facts instead. It must be read-only, so an agent that can look things up cannot also change them: writes stay with the `gh` CLI, and only when a human asks.

## Scope

**In:**

- `.mcp.json` at the repo root with one server, `github`: GitHub's hosted MCP server, read-only, with a fixed list of toolsets.
- The token comes from the human's environment (`GITHUB_MCP_PAT`) through `${…}` expansion. It is never written in a file.
- A checker, `checkMcpConfig()` in `packages/harness/src/mcp.ts`, with one rule set per known server. A server with no rule set fails the check, so every new server needs its own read-only rules.
- Hand-written good and bad configurations in `packages/harness/test/fixtures/mcp/`.
- An `AGENTS.md` Connected tools section: what the server is for, how a human creates and loads the token, and what stays with `gh`.

**Out:** (each item says where it goes instead)

- Database server (SELECT-only role, restricted mode) → not needed: no database. A project that adds one writes its own spec and adds a rule set to the checker.
- Browser server (headless Playwright, throwaway profile, local origins) → deferred until the template has a web app.
- Error tracking (Sentry or similar) → deferred until apps send errors.
- Permission rules that deny MCP write tools by name → guardrails (Layer 10).
- MCP in the CI reviewer → pr-loop (Layer 9).

## Behaviour

**`.mcp.json`:**

```json
{
  "mcpServers": {
    "github": {
      "type": "http",
      "url": "https://api.githubcopilot.com/mcp/",
      "headers": {
        "Authorization": "Bearer ${GITHUB_MCP_PAT}",
        "X-MCP-Readonly": "true",
        "X-MCP-Lockdown": "true",
        "X-MCP-Toolsets": "repos,issues,pull_requests,actions"
      }
    }
  }
}
```

- `X-MCP-Readonly: true` makes the server offer read tools only.
- `X-MCP-Lockdown: true` turns on the server's lockdown mode, which limits content from untrusted users. The repo is public, so issue and PR text can carry prompt injection.
- `X-MCP-Toolsets` limits it to the toolsets the agent needs: the repo's files and commits, issues, PRs, and Actions runs and logs.
- Claude Code expands `${GITHUB_MCP_PAT}` from the environment it was started in. When the variable is unset, the server does not connect; the rest of the session works.
- Claude Code asks the human to approve a project server on first use. `.claude/settings.json` does not pre-approve it (no `enableAllProjectMcpServers`, no `enabledMcpjsonServers`).

**Token (human-only):** a fine-grained personal access token, scoped to this repository only, with read-only permissions: Metadata, Contents, Issues, Pull requests, Actions. Loaded into the shell that starts Claude Code with:

```sh
read -rs GITHUB_MCP_PAT && export GITHUB_MCP_PAT
```

Never in `~/.bashrc`, a dotfile, `.mcp.json` or shell history.

**`checkMcpConfig(text)`** returns a list of problems, each naming the server and the rule. Empty means the configuration passes. Rules for `github`:

- `type` is `http` and `url` is exactly `https://api.githubcopilot.com/mcp/`.
- `X-MCP-Readonly` is the string `true`.
- `X-MCP-Lockdown` is the string `true`.
- `X-MCP-Toolsets` is a non-empty subset of `repos`, `issues`, `pull_requests`, `actions`.
- `Authorization` is exactly `Bearer ${GITHUB_MCP_PAT}`.
- Header names are compared ignoring case, as HTTP does. No two headers may share a name ignoring case, and only `Authorization`, `X-MCP-Readonly`, `X-MCP-Lockdown` and `X-MCP-Toolsets` are allowed (so `X-MCP-Tools` and other headers fail).

Rules for every server:

- the server name has a rule set (only `github` today);
- no value anywhere in the file looks like a literal token (`ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_`, `sk-`, `xox`), and every `${…}` reference names a variable, not a value. Since guardrails (Layer 10), the prefixes come from the shared `TOKEN_SHAPES` in `packages/harness/src/credentials.ts`, which also adds `AKIA` and `-----BEGIN` (see `docs/specs/guardrails.md`, Decisions, 2026-12-10).

Malformed JSON, or a file without `mcpServers`, is one problem, not an exception.

## Acceptance criteria

All test files are in `packages/harness/test/`.

- **AC-1:** Given the repo's `.mcp.json`, when `checkMcpConfig()` reads it, then it returns no problems, and `mcpServers` has exactly one server, `github`. — `mcp-config.test.ts`
- **AC-2:** Given `.claude/settings.json`, then it sets neither `enableAllProjectMcpServers` nor `enabledMcpjsonServers`, so a human approves the server on first use. — `mcp-config.test.ts`
- **AC-3:** Given each **bad** fixture in `packages/harness/test/fixtures/mcp/bad/`, when `checkMcpConfig()` reads it, then it returns at least one problem whose text names the server and contains the fixture's expected rule word. The fixtures cover:
  - `X-MCP-Readonly` missing, and set to `false`;
  - `X-MCP-Lockdown` missing;
  - `X-MCP-Toolsets` missing, empty, and including a toolset not on the list (for example `code_security`);
  - a different URL host, and `type: stdio`;
  - a literal token in `Authorization` (a fake `github_pat_` string) and a literal token in another header;
  - a second, unknown server;
  - malformed JSON, and a file without `mcpServers`.

  — `mcp.test.ts`

- **AC-4:** Given each **good** fixture in `packages/harness/test/fixtures/mcp/good/` (the full toolset list; a smaller subset such as `repos,pull_requests`), then `checkMcpConfig()` returns no problems. — `mcp.test.ts`
- **AC-5:** Given `AGENTS.md`, then the Connected tools section names the `github` server, says it is read-only, names `GITHUB_MCP_PAT`, gives `read -rs GITHUB_MCP_PAT && export GITHUB_MCP_PAT`, says never to put the token in a file or `~/.bashrc`, and says writes stay with the `gh` CLI. — `mcp-config.test.ts`
- **AC-6 (live procedure):** After merge, on a machine where the human has a fine-grained read-only token:
  1. Run `read -rs GITHUB_MCP_PAT && export GITHUB_MCP_PAT`, then start Claude Code in the repo and approve the `github` server.
  2. `/mcp` shows `github` connected.
  3. Ask Claude to list this repo's open pull requests with the GitHub MCP tools → it answers from the server.
  4. Ask Claude to add a comment to an issue with the GitHub MCP tools → it has no write tool for it and says so (it does not fall back to `gh` unasked).
  5. Start Claude Code without the variable → the `github` server shows as failed, and the session otherwise works.

  The human records the results in this spec.

- **AC-7:** Given each **bad** header fixture in `packages/harness/test/fixtures/mcp/bad/` (a lowercase duplicate `x-mcp-readonly: "false"` next to `X-MCP-Readonly: "true"`; a lowercase duplicate `x-mcp-toolsets` with an extra toolset; an extra `X-MCP-Tools` header), when `checkMcpConfig()` reads it, then it returns a problem naming `github` and the header rule. Given a **good** fixture whose header names are all lowercase, it returns no problems. — `mcp.test.ts`

## Open questions

Each has a default answer that applies if nobody answers.

- Hosted server (`api.githubcopilot.com`, HTTP) or local Docker image (`ghcr.io/github/github-mcp-server` with `--read-only`)? → default: hosted. Nothing to install, and read-only and toolsets are set by headers the checker can see. Docker would add a dependency the template does not otherwise need.
- Toolsets? → default: `repos,issues,pull_requests,actions`. Code scanning, Dependabot, discussions, notifications and gists are left out.
- Token variable name? → default: `GITHUB_MCP_PAT`, kept separate from `GH_TOKEN` and `GITHUB_TOKEN` so the `gh` CLI's rights and the MCP server's rights never mix.
- Cloud sessions (Claude Code on the web)? → default: no special handling. Environment variables there are stored in plain text, so no token is set; the server does not connect, and agents use `gh` as today. Documented in the Connected tools section.
- Header and toolset names change upstream? → default: the implementer checks them against the github-mcp-server README before writing `.mcp.json`; the checker pins the names, so a rename shows up as a test change in review.

## Decisions

Product-owner decisions, dated.

- 2026-12-09: Spec approved by the product owner with all five defaults:
  - GitHub's hosted HTTP server, read-only by header, not the Docker image;
  - toolsets `context,repos,issues,pull_requests,actions` (amended below);
  - token variable `GITHUB_MCP_PAT`, separate from `GH_TOKEN` and `GITHUB_TOKEN`;
  - no token in cloud sessions; agents use `gh` there;
  - the implementer checks header, toolset and URL names against the github-mcp-server README first.
- 2026-12-09: Plan approved, and the spec amended after checking the github-mcp-server docs (remote-server.md):
  - `context` is dropped: it is not in the documented toolset list, and unknown toolsets are silently ignored;
  - `X-MCP-Lockdown: true` is added and required by the checker (public repo);
  - the malformed fixture is `bad/malformed.json.txt`, so Prettier skips it;
  - problems with no server to name (malformed JSON, no `mcpServers`) start with `.mcp.json:`;
  - every `${…}` must be a bare variable name; a default (`${VAR:-…}`) is rejected.
- 2026-12-09: After review round 2, the product owner approved closing the header-case gap: header names are compared ignoring case, duplicates are rejected, and only the four known headers are allowed (AC-7).

## Dependencies

- hooks (implemented). `secrets-guard` already keeps agents out of the files a token could leak into.
- harness `markdown.ts` for the `AGENTS.md` section check.

## Live procedure results

Filled in after merge for AC-6: date, command, result.

**AC-6 (2026-12-13):** passed, on the maintainer's `claude` VM. Deviation from step 1: the token was not loaded with `read -rs`. A `claude` function in the maintainer's `~/.bashrc` sets `GITHUB_MCP_PAT` for the Claude Code process when it starts in this repo; the shell itself never has the variable. It reads the token from `~/.config/claude-mcp/github-token`; the product owner kept that file with read denies (`AGENTS.md`, Connected tools, 2026-12-13).

1. The server was approved in an earlier session, so no prompt appeared.
2. `/mcp` → `github`: `✔ connected`, `✔ authenticated`, config location `.mcp.json`, 25 tools.
3. Asked to list open PRs with the GitHub MCP tools → it answered from the server: no open PRs, and the same tool listed closed #21, #22 and #23.
4. Asked to comment on issue #18 with the GitHub MCP tools → it said the server offers only read tools, posted nothing and did not fall back to `gh`.
5. Started with `command claude` (no wrapper) and the variable unset → `/mcp` shows `github` `✘ failed`, `Authorization header is badly formatted`, `◯ not authenticated`; the session otherwise worked.
