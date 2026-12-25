# ai-bootstrap

A template repository for AI-led development. It holds the harness (the files, checks, agents and rules) that lets a coding agent plan, build, test and verify changes, while a human keeps control of merging.

- Start here: [`AGENTS.md`](AGENTS.md)
- How the harness was built: [`docs/harness-plan.md`](docs/harness-plan.md)
- Specs: [`docs/specs/`](docs/specs/README.md)
- Human setup and its state: [`docs/setup.md`](docs/setup.md)
- Lessons so far: [`docs/retros/`](docs/retros/README.md)

## Use it for a new project

The quickest way in: tell any coding agent

> Fetch and follow the instructions at https://raw.githubusercontent.com/sam-bush-projects/ai-bootstrap/main/bootstrap.md to bootstrap my AI repo.

It asks you a few questions, then takes path A or B below and stops wherever you decide. To do it yourself, there are two ways in. Pick by stack.

### A. Same stack (TypeScript, Node, pnpm): copy the template

1. Create the repo from this one: **Use this template** on GitHub, or `gh repo create <owner>/<name> --template sbush92/ai-bootstrap --private --clone`.
2. Delete `bootstrap.md`: its URL points to the template, not your repo. Then replace the maintainer and repo names. These files name them:
   - `.github/CODEOWNERS` (`@sbush92`);
   - `docs/setup.md` (every command);
   - `packages/harness/test/pr-loop.test.ts` (the CODEOWNERS test).

   `grep -rn "sbush92" --exclude-dir=node_modules .` should then find only history: `docs/retros/`, `docs/specs/`, `docs/harness-plan.md` and the version line in `docs/harness-bootstrap-prompt.md`.

3. Install and check: `pnpm install`, then `pnpm check`.
4. Do the human setup in [`docs/setup.md`](docs/setup.md) **before** the first feature: ruleset from the file, secret scanning and push protection, the `retro` label, sandbox dependencies on each machine. Verify each row and set its state.
5. Rewrite the product paragraph and Status in `AGENTS.md`, empty the lessons log only if you want a fresh start, and record your own decisions in `docs/harness-plan.md`.
6. Add your own sensitive paths to `.github/security-paths.txt`, for example the folder that fetches other sites. A change to a listed path needs a security review before the push.
7. Start your first feature with the `write-spec` skill. If the idea is still rough, run the `grill-me` skill first to agree a brief.

### B. Another stack, or an existing repo: use the prompt

Give an agent [`docs/harness-bootstrap-prompt.md`](docs/harness-bootstrap-prompt.md) in the target repository. It discovers the repo, proposes a layer plan with questions for you, and builds the harness one layer per PR, adapted to that stack. Point it at this repo as the worked example.

## Keep it improving

Every Monday `retro.yml` opens a `Retro: week of <date>` issue. Run the `retro` skill on it. Lessons that apply to any repo go into the prompt as well as this repo's rules.
