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

| Path              | What it is                                                                                     |
| ----------------- | ---------------------------------------------------------------------------------------------- |
| `src/domain/`     | Constants, journey checks, replay timing, clearing and icon timing. No DOM, MapLibre or clock. |
| `src/overlay.ts`  | One MapLibre custom WebGL2 layer: the dark, the clearing and the trail.                        |
| `src/icons.ts`    | Stop and landmark icons: one symbol layer above the dark, reset when one lights.               |
| `src/controls.ts` | The replay clock and frame loop, the button, slider and date, and the `?fps=1` counter.        |
| `src/main.ts`     | The map, the wiring and `globalThis.travelMap` for the e2e tests.                              |
| `src/style.ts`    | The light street-map look: layers for the map files in `public/data/`.                         |
| `public/data/`    | The journey, landmarks and Utah map data, generated (its `README.md`).                         |
| `fetch/`          | Scripts run by hand to download region data. A sensitive path.                                 |

## Gotchas

- The site is served under a sub-path: build data URLs from `document.baseURI`.
- MapLibre's worker is loaded through a blob, so hosts need not serve `.mjs` as JavaScript.
- The region's bounds are in `src/main.ts` and `fetch/utah.py` (with a margin). Change both.
- The shader repeats `clearness()` with `smoothstep`, and the path interpolation from `positionAt()`. Change both sides.
- The drawn clearing uses one km scale for the whole map, so it differs from `clearnessAt()` by up to about 4% in the far north and south.
- The jump rule is `legsOf()` in `replay.ts`: clearing, landmarks and the overlay all use it.
- The replay second lives in `controls.ts`. Move it only with `seek()`, so position, icons, slider, date and map stay together.
- The clock adds up time between animation frames, and starts afresh when the tab is hidden or shown.
- An unlit icon has an empty name. Hiding it by opacity would still push town names off the map.
