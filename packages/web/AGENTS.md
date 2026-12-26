# packages/web

The static site: a dark map of Utah that clears as a made-up path replays. Spec: `docs/specs/replay-prototype.md`.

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
| `src/style.ts`   | The light street-map look: one layer set for each file in `public/data/`.         |
| `public/data/`   | The journey and Utah map data, generated (its `README.md`).                       |
| `fetch/`         | Scripts run by hand to download region data. A sensitive path.                    |

## Gotchas

- The site is served under a sub-path: build data URLs from `document.baseURI`.
- MapLibre's worker is loaded through a blob, so hosts need not serve `.mjs` as JavaScript.
- The region's bounds are in `src/main.ts` and `fetch/utah.py` (with a margin). Change both.
- The shader repeats `clearness()` with `smoothstep`, and the path interpolation from `positionAt()`. Change both sides.
- The drawn clearing uses one km scale for the whole map, so it differs from `clearnessAt()` by up to about 4% in the far north and south.
- `src/overlay.ts` repeats the jump rule of `clearnessAt()` when it builds the legs. Change both sides.
