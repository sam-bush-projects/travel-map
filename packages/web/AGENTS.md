# packages/web

The static site: a dark map of Moab that clears as a made-up path replays. Spec: `docs/specs/replay-prototype.md`.

## Commands

```sh
pnpm --filter @ai-bootstrap/web dev        # local site
pnpm --filter @ai-bootstrap/web build      # to dist/
pnpm --filter @ai-bootstrap/web test       # domain rules (also run by pnpm check)
pnpm --filter @ai-bootstrap/web test:e2e   # real Chrome (CHROME_PATH, or /usr/bin/google-chrome)
```

## Map

| Path             | What it is                                                                        |
| ---------------- | --------------------------------------------------------------------------------- |
| `src/domain/`    | Constants, journey checks, replay timing and clearing. No DOM, MapLibre or clock. |
| `src/overlay.ts` | One MapLibre custom WebGL2 layer: the dark, the clearing and the trail.           |
| `src/main.ts`    | The map, the frame loop and `globalThis.travelMap` for the e2e tests.             |
| `public/data/`   | The journey and terrain tiles (its `README.md`).                                  |
| `fetch/`         | Scripts run by hand to download region data. A sensitive path.                    |

## Gotchas

- The site is served under a sub-path: build data URLs from `document.baseURI`.
- MapLibre's worker is loaded through a blob, so hosts need not serve `.mjs` as JavaScript.
- The region's bounds are in `src/main.ts` and `fetch/terrain.mjs`. Change both.
- The shader repeats `clearness()` with `smoothstep`, and the path interpolation from `positionAt()`. Change both sides.
- `src/overlay.ts` repeats the jump rule of `clearnessAt()` when it builds the legs. Change both sides.
