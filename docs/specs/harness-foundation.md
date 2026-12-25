---
status: implemented
phase: harness
packages: [root]
---

# harness-foundation: project memory and the spec system

Covers harness Layers 1 and 2.

## Problem

Agent sessions start with no shared context, and work has no agreed starting point. Each session re-learns the repo and guesses at what "done" means.

## Scope

**In:**

- Root `AGENTS.md` with the sections listed in Behaviour.
- `CLAUDE.md` as a one-line `@AGENTS.md` import.
- `docs/specs/README.md` (workflow, criteria rules, status values, index) and `docs/specs/_template.md`.
- `docs/harness-plan.md` with the layer plan and decisions.

**Out:**

- Per-package `AGENTS.md` files → added with each package (first: `packages/harness` in fast-feedback).
- Automated tests for the criteria below → fast-feedback, which adds the test runner.
- Content of the Subagents, Skills, Hooks and later sections → their own layers.

## Behaviour

- `AGENTS.md` has these `##` sections: Product, Status, Commands, Architecture map, Dependency rules, Conventions, Definition of done, Boundaries, Limits, Subagents, Skills, Hooks, Connected tools, Pull requests, Guardrails, Learning loop.
- Commands that do not work yet are marked _planned_.
- `CLAUDE.md` is exactly `@AGENTS.md` plus a newline.
- The template has frontmatter `status`, `phase`, `packages` and the sections Problem, Scope, Behaviour, Acceptance criteria, Open questions, Decisions, Dependencies.
- Every `docs/specs/*.md` except `README.md` and `_template.md` appears in the index, and its index status matches its frontmatter status.

## Acceptance criteria

All tests are in `packages/harness/test/foundation.test.ts` (added with fast-feedback).

- **AC-1:** Given the repo, when `AGENTS.md` is parsed, then every section listed in Behaviour exists as a `##` heading.
- **AC-2:** Given the repo, when `CLAUDE.md` is read, then its content is exactly `@AGENTS.md\n`.
- **AC-3:** Given `docs/specs/_template.md`, when parsed, then it has frontmatter keys `status`, `phase`, `packages` and every section listed in Behaviour.
- **AC-4:** Given a spec file not listed in the index, when the test runs, then it fails and names the file.
- **AC-5:** Given a spec whose frontmatter status differs from the first word of its index status, when the test runs, then it fails and names the spec.
- **AC-6:** Given a spec with a `status` outside `draft | approved | implemented | superseded`, when the test runs, then it fails and names the spec.
- **AC-7:** Given the Limits table in `AGENTS.md`, when parsed, then every row has a non-empty Value and Set-in column.

Run them with `pnpm check`, or alone with `pnpm --filter @ai-bootstrap/harness test`.

## Open questions

None open.

## Decisions

- 2026-12-09: The repository is a **reusable harness template**, not a product (product owner).
- 2026-12-09: Harness code is TypeScript on Node 22 with pnpm workspaces (product owner, recommended default).
- 2026-12-09: The original brief moves to `docs/harness-bootstrap-prompt.md` and stays as reference.

## Dependencies

None.
