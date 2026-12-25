# packages/test-utils

Shared test helpers for every package. Dev-only: add it as `"@ai-bootstrap/test-utils": "workspace:*"` in `devDependencies`. It imports no workspace package.

## Commands

```sh
pnpm --filter @ai-bootstrap/test-utils test   # its own tests (also run by pnpm check)
```

## Map

| Path                   | What it is                                                                         |
| ---------------------- | ---------------------------------------------------------------------------------- |
| `src/network-guard.ts` | Side-effect module for Vitest `setupFiles`. Blocks connections to non-local hosts. |
| `src/hosts.ts`         | `isLocalHost()`: loopback names and addresses.                                     |
| `src/clean-env.ts`     | `cleanEnv()`: environment without `GIT_*` and CI event variables.                  |
| `src/ipv6.ts`          | `ipv6LoopbackAvailable()`: whether `::1` can be used on this machine.              |
| `src/index.ts`         | Package entry: `cleanEnv`, `isLocalHost`, `ipv6LoopbackAvailable`.                 |

Import the guard as `@ai-bootstrap/test-utils/network-guard`, everything else from `@ai-bootstrap/test-utils`.

## Specs

- `docs/specs/test-pyramid.md` → `test/network-guard.test.ts` (AC-2 to AC-4), `test/clean-env.test.ts` (AC-6, AC-7)

## Gotchas

- The guard wraps `net.Socket.prototype.connect`. `http` passes the URL path as `path` alongside host and port, so only a call with a `path` and no host or port counts as a Unix socket.
- The guard covers the Vitest process only, not child processes a test spawns.
- Some machines have no IPv6 (this cloud container, for one). The `::1` test then checks that the guard allows the connection, not that a request succeeds.
- Exports point at `.ts` sources. That works because only Vitest and `tsc --noEmit` load them. A package that must run in plain Node needs a build step first.
