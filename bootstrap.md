# Bootstrap an AI-led repo with ai-bootstrap

These instructions are for you, the coding agent. The human started you with:

> Fetch and follow the instructions at https://raw.githubusercontent.com/sam-bush-projects/ai-bootstrap/main/bootstrap.md to bootstrap my AI repo.

## What this is

ai-bootstrap is a harness for AI-led development: the files, checks, agents and rules that let a coding agent plan, build, test and verify changes, while a human keeps control of merging. The worked example is `sam-bush-projects/ai-bootstrap`; its [AGENTS.md](https://raw.githubusercontent.com/sam-bush-projects/ai-bootstrap/main/AGENTS.md) shows the finished harness.

## Before you start

Ask the human these questions, then wait for the answers. Write no file and create no repository until they answer.

- A new repository or an existing one? Which stack (language, package manager)?
- Where does it live (GitHub owner and name), and should it be private?
- Which agent and which machines will run sessions? The sandbox needs a check on each machine.

## Pick a path

### A. New project, TypeScript + Node + pnpm

1. Create the repo from the template: `gh repo create <owner>/<name> --template sam-bush-projects/ai-bootstrap --private --clone`.
2. Follow path A of [README.md](https://raw.githubusercontent.com/sam-bush-projects/ai-bootstrap/main/README.md) ("Use it for a new project") from step 2 on. You already did step 1.
3. The human does the rows of the setup ledger, [docs/setup.md](https://raw.githubusercontent.com/sam-bush-projects/ai-bootstrap/main/docs/setup.md). You give them the exact commands and verify each row after they run it.

### B. Another stack, or an existing repo

Fetch [the bootstrap prompt](https://raw.githubusercontent.com/sam-bush-projects/ai-bootstrap/main/docs/harness-bootstrap-prompt.md) and follow it. It starts with discovery and a layer plan, and waits for the human to approve the plan.

## Never

- Never merge, approve a PR or enable auto-merge. A human merges.
- Never force-push, or push to the default branch.
- Never read or print secrets (`.env` files, tokens, keys).
- Never change repository settings. Those are human steps on the ledger: give the command, don't run it.
- Never commit, push or open a PR unless the human asks.

## Report

When you stop, tell the human:

- which path you took (A or B);
- what you created (repository, files, branches, PRs);
- the check command you ran and its last line;
- the human steps left, each with its exact command.
