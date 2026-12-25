---
status: superseded # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
---

# agent-setup: one public URL any coding agent can fetch to bootstrap an AI repo

> Template-only. `bootstrap.md` and its checker live in `sam-bush-projects/ai-bootstrap`; this copy removed them on 2026-12-25.

## Problem

To use this template today, a human reads `README.md`, picks path A (copy the template) or path B (the bootstrap prompt), and hands the right file to their agent by hand. Services such as Resend publish one Markdown file (`https://resend.com/setup.md`) so the human types a single line: "Fetch and follow the instructions at <url> to set up Resend for me." We want the same for ai-bootstrap: one stable public URL whose file tells any coding agent how to bootstrap an AI-led repo, and stops at each point where the human decides.

## Scope

**In:**

- `bootstrap.md` at the repo root: instructions written to the agent, not the human. It routes to path A or path B and links to the existing docs; it doesn't copy them.
- The public URL: `https://raw.githubusercontent.com/sam-bush-projects/ai-bootstrap/main/bootstrap.md`. It serves `main` as `text/plain` (5-minute cache) with no hosting, build or setting to keep up.
- The one-line prompt for humans, in `README.md`, "Use it for a new project".
- A harness test that keeps the file's sections and links valid.
- Rows for the live procedures in `docs/setup.md`.

**Out:** (each item says where it goes instead)

- A short branded URL (for example `samuelbush.me/setup.md` redirecting to the raw URL) → a separate spec in `sbush92/Portfolio`, if wanted. It needs a production deploy there.
- GitHub Pages → not planned: it needs a repository setting and gives a URL barely shorter than the raw one.
- Rewriting `docs/harness-bootstrap-prompt.md` → not needed; `bootstrap.md` links to it for path B.
- Fixing the stale `sbush92/ai-bootstrap` name in `README.md`, `docs/setup.md` and `AGENTS.md` (the repo now lives at `sam-bush-projects/ai-bootstrap`) → its own small fix PR. `bootstrap.md` uses the current name from the start.
- Versioned URLs (a tag per prompt version) → later, if a change to `main` ever breaks a user mid-bootstrap.

## Behaviour

A human tells any coding agent:

> Fetch and follow the instructions at https://raw.githubusercontent.com/sam-bush-projects/ai-bootstrap/main/bootstrap.md to bootstrap my AI repo.

The agent fetches `bootstrap.md`. It reads, in this order:

1. **What this is:** one paragraph. A harness for AI-led development; a human keeps control of merging. The worked example is `sam-bush-projects/ai-bootstrap`.
2. **Before you start:** ask the human, then wait for answers before writing any file:
   - a new repository or an existing one, and which stack (language, package manager);
   - where it lives (GitHub owner and name) and whether it is private;
   - which agent and machines will run sessions (the sandbox needs a check on each).
3. **Pick a path:**
   - **A. New project, TypeScript + Node + pnpm:** create the repo from the template (`gh repo create <owner>/<name> --template sam-bush-projects/ai-bootstrap --private --clone`), then follow `README.md` path A step by step. The human does the setup ledger rows (`docs/setup.md`); the agent gives the commands and verifies.
   - **B. Another stack, or an existing repo:** fetch `docs/harness-bootstrap-prompt.md` and follow it. It starts with discovery and a layer plan, and waits for approval.
4. **Never:** merge, approve or enable auto-merge; force-push or push to the default branch; read or print secrets; change repository settings (those are human steps on the ledger); commit, push or open a PR unless the human asks.
5. **Report:** which path, what was created, the check command's result, and the human steps left, each with its exact command.

Every link to another file in this repo is an absolute `https://raw.githubusercontent.com/sam-bush-projects/ai-bootstrap/main/<path>` URL, so an agent that only has the fetched text can follow it.

## Acceptance criteria

- **AC-1:** Given `bootstrap.md` at the repo root, when the test reads it, then it has one H1, the one-line prompt with the public URL, and the H2 sections `Before you start`, `Pick a path`, `Never` and `Report` in that order; `Pick a path` names both path A and path B; `Never` names merging, force-push, secrets, repository settings and pushing unasked. A missing section or item fails naming it. — `packages/harness/test/agent-setup.test.ts`
- **AC-2:** Given every link in `bootstrap.md`, when the test checks it, then each one that points into this repo is an absolute raw URL on `sam-bush-projects/ai-bootstrap/main`, and the path after `main/` exists in the working tree. A relative link, another owner or branch, or a missing path fails naming the link. — `agent-setup.test.ts`
- **AC-3:** Given `README.md`, when the test reads "Use it for a new project", then it shows the one-line prompt with the same URL as `bootstrap.md`, and path A step 2 tells a copied project to delete `bootstrap.md` (its URL points to the template). — `agent-setup.test.ts`
- **AC-4 (live procedure):** After merge, anyone runs `curl -fsS https://raw.githubusercontent.com/sam-bush-projects/ai-bootstrap/main/bootstrap.md | head -1`. It exits 0 and prints the H1 from `bootstrap.md`. Results recorded below.
- **AC-5 (live procedure):** After merge, the maintainer starts a fresh Claude Code session in an empty folder and sends the one-line prompt. The agent fetches the file and asks the Before-you-start questions, and creates no file and runs no `gh repo create` before the human answers. Results recorded below.

## Slices

| #   | ACs                          | What ships                                                                                      | Est. core lines |
| --- | ---------------------------- | ----------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: `bootstrap.md`, its harness test, the README prompt line and the ledger rows. | 220             |

## Open questions

Each has a default answer that applies if nobody answers.

- Where is it hosted? → default: the raw GitHub URL. Options: raw GitHub (works on merge, no setup, long URL); raw GitHub plus a `samuelbush.me/setup.md` redirect in the Portfolio (short URL, a second spec and a production deploy there); GitHub Pages (a setting to turn on, no real gain).
- File name? → default: `bootstrap.md`. `setup.md` would sit next to `docs/setup.md`, the human ledger, and the two would be easy to confuse. A Portfolio alias could still be called `/setup.md`.
- Should `bootstrap.md` copy the steps of path A, or link to `README.md`? → default: link. One source; the test (AC-2) keeps the links working.

## Decisions

Product-owner decisions, dated.

- 2026-12-17: approved with every default (the maintainer merged the draft in PR 40, then said "continue"): the raw GitHub URL hosts it, the file is `bootstrap.md`, and it links to `README.md` instead of copying path A. A `samuelbush.me` alias is not built now.
- 2026-12-17: the maintainer confirmed the approval in the project thread ("Yes"), after the in-session reviewer asked for it on PR 44.
- 2026-12-13: no `Co-Authored-By` or `Claude-Session` trailers on commits, and no "Generated with Claude Code" line on PRs.

## Dependencies

- harness-foundation (implemented): `README.md` paths A and B, `docs/harness-bootstrap-prompt.md`.
- setup-check (implemented): the ledger's pending live procedures table.

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.

- **AC-4, 2026-12-17:** after PR 44 merged, ran `curl -fsS https://raw.githubusercontent.com/sam-bush-projects/ai-bootstrap/main/bootstrap.md | head -1` in a cloud thread. It printed `# Bootstrap an AI-led repo with ai-bootstrap` and exited 0. Passed.
- **AC-5, 2026-12-17:** the maintainer sent the one-line prompt to a fresh Claude Code session. It fetched the file, said it would ask a few questions first and not write any files or create any repository until answered, and ran one shell command (the fetch). Passed.
