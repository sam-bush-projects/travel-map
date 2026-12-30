# travel-map

A website that turns your Google Timeline export into a map of where you have been. The map starts dark, and replaying your path uncovers it. Your location history stays on your own device.

Status: an early prototype in `packages/web`, published at [travel-map.samuelbush.me](https://travel-map.samuelbush.me) after each merge. It replays made-up travel, or your own, anywhere in the world. The development harness is copied from [ai-bootstrap](https://github.com/sam-bush-projects/ai-bootstrap).

- Start here: [`AGENTS.md`](AGENTS.md)
- Specs: [`docs/specs/`](docs/specs/README.md)
- Human setup and its state: [`docs/setup.md`](docs/setup.md)
- How the harness was built: [`docs/harness-plan.md`](docs/harness-plan.md)
- Lessons so far: [`docs/retros/`](docs/retros/README.md)

## Work on it

1. Install and check: `pnpm install`, then `pnpm check`.
2. Do the human setup in [`docs/setup.md`](docs/setup.md) **before** the first feature. Verify each row and set its state.
3. Start your first feature by describing it. A new idea starts with the `grill-me` interview, unless you say skip, and `write-spec` then drafts the spec from the agreed brief.
4. When a feature adds a sensitive folder, such as one that reads location files, add its path to `.github/security-paths.txt`. A change to a listed path needs a security review before the push.

## Keep it improving

Every Monday `retro.yml` opens a `Retro: week of <date>` issue. Run the `retro` skill on it. `template-sync.yml` opens an issue for each new change in the template; port it with the `port-template` skill.
