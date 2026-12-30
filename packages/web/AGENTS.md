# packages/web

The static site: a dark map that clears as a made-up path, or a visitor's own Timeline file, replays. The front page is a plain map of the whole world; Utah is at `?region=utah` and Japan at `?region=japan`. Published at `travel-map.samuelbush.me`. Specs: `docs/specs/public-launch.md`, `replay-prototype.md`, `japan-replay.md`, `worldwide-map.md`, `timeline-import.md`, `journey-pacing.md`, `replay-zoom.md`, `replay-awake.md`.

## Commands

```sh
pnpm --filter @ai-bootstrap/web dev        # local site
pnpm --filter @ai-bootstrap/web build      # to dist/
pnpm --filter @ai-bootstrap/web test       # domain rules (also run by pnpm check)
pnpm --filter @ai-bootstrap/web test:e2e   # real Chrome (CHROME_PATH, or /usr/bin/google-chrome)
```

## Map

| Path              | What it is                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `src/domain/`     | Regions, constants, journey checks, cleaning, travel in a region, timing, pace, clearing, icons and views. No DOM, MapLibre or clock. |
| `src/overlay.ts`  | One MapLibre custom WebGL2 layer: the dark, the clearing and the trail.                                                               |
| `src/icons.ts`    | Stop and landmark icons: one symbol layer above the dark, reset when one lights.                                                      |
| `src/awake.ts`    | Keeps the screen on while a replay plays (Screen Wake Lock).                                                                          |
| `src/follow.ts`   | Moves the map with the journey on screen, until the visitor moves it.                                                                 |
| `src/controls.ts` | The replay clock and frame loop, the button, slider and date, and the `?fps=1` counter.                                               |
| `src/import.ts`   | The button that reads a Timeline file, and the words about it.                                                                        |
| `src/main.ts`     | The map, the wiring and `globalThis.travelMap` for the e2e tests.                                                                     |
| `src/style.ts`    | The light street-map look: layers for the region's files in `public/data/`, or for the world's one packed file.                       |
| `src/world.ts`    | Serves the downloaded world map to MapLibre from memory, and refuses one that is cut short.                                           |
| `index.html`      | The page's frame, styles, export steps and the links to the other maps (`main.ts` turns the page's own into "World").                 |
| `public/data/`    | Each region's journey and map data, generated (its `README.md`).                                                                      |
| `fetch/`          | Scripts run by hand to download region data. A sensitive path.                                                                        |
| `public/`         | Copied to the site as is: `privacy.html`, `guide.html` (the export guide), `pages.css` and `_headers`, a sensitive path.              |
| `wrangler.json`   | Publishes `dist/` to Cloudflare (`.github/workflows/publish.yml`). A sensitive path.                                                  |

## Gotchas

- The site is served under a sub-path: build data URLs from `document.baseURI`.
- MapLibre's worker is loaded through a blob, so hosts need not serve `.mjs` as JavaScript.
- `Region.sea` marks the country-sized look: sea, borders, fewer roads, town sizes and small icons.
- The links sit at the top right, so the alert starts below them.
- A region's settings are in `src/domain/regions.ts`. Its bounds, with a margin, are also in its `fetch/` script. Change both.
- The shader repeats `clearness()` with `smoothstep`, after reading the clearing's texture, and the path interpolation from `positionAt()`. Change both sides.
- The overlay draws the clearing in screen space in every frame, into a texture made smaller as the clearing gets wider on screen. It stores a straight ramp, not the curve: only a ramp survives being enlarged. Each pixel takes the km at its own latitude.
- On the world map the clearing is never under `LEAST_CLEAR_PX` to each side, so zoomed far out it is wider than `clearnessAt()` says.
- On the world map `setTransformConstrain()` replaces all of MapLibre's limits, so that a phone can zoom out to the whole world. It keeps the view inside the world north and south, or the world inside the view. It reads the zoom limits when called: `follow.ts` moves the least one. It brings a centre past 180° back round.
- A journey's longitudes may be up to 540: `unrolled()` (`domain/unroll.ts`) cuts the world at the travel's widest gap, so that travel across the date line is in one piece. `camera()` and `fitted()` are right across the line only for a journey that has been through it. Compare places with `kmBetween()`, or take the copy of a place nearest the map's middle.
- Only the world map repeats sideways. The overlay draws the path once for each copy of the world with the path on screen or near it, and its dark covers the screen.
- The jump and cut rules are in `legsOf()` in `replay.ts`: clearing, landmarks and the overlay all use it.
- The world's made-up journey never crosses the date line. One that did would need `unrolled()` in `load()` in `main.ts`.
- The demo journeys are timed by `buildTimeline()`, a visitor's file by `pace()`. It takes a cleaned journey and cleans nothing. A trip's rest is its last point repeated, so two points can share a time.
- The replay second lives in `controls.ts`. Move it only with `seek()`, so position, icons, slider, date and map stay together.
- The clock adds up time between animation frames, and starts afresh when the tab is hidden or shown.
- An unlit icon has an empty name. Hiding it by opacity would still push town names off the map.
- On Utah, a landmark near the west edge is named first, and never to its left: phones cut that name off. Other names may go to the right of their icon, to make up for the room it takes. Japan is too crowded for this rule. After changing it, compare which names show at 320 to 430 px.
- Add the overlay on `style.load`, never on `load`: MapLibre paints before `load`, and it drops custom layers when the graphics context is lost.
- `positionAt()`, `clearnessAt()` and the overlay must agree when points share a time. Change them together.
- Tests hide symbol layers before they sample brightness, so no icon sits on a sample. Utah's tests also serve their own `landmarks.json`.
- `fetch/japan.py` takes about 2.5 minutes. After it, run `japan.test.ts`: it checks that the Shinkansen lines have no holes, and that motorways connect the main cities.
- Overture has no usable row for some well-known places under an exact name. Himeji and Matsumoto castles are found by their castle parks.
- The Shinkansen's rows are named in several ways, so `rail()` in `fetch/japan.py` looks at every name.
- Overture gives Takamatsu, Marugame and Sakaide the same population, so the last two names are drawn too large. The data is left as it is.
- The world map is downloaded whole before the file button turns on. Never ask for it in pieces: that would tell the host where a visitor has been.
- Dates and days are read with `clockOf()`. The world has no `timeZone`: each point has the offset its file wrote. A time with none is read as UTC, not in the browser's zone.
- An iPhone writes a path in UTC, so `readTimeline()` gives its points the offset of the nearest point in time that has one. The dates are right in the owner's own file. If one is wrong abroad, look at Android's `startTimeTimezoneUtcOffsetMinutes` first.
- On the world map the view is `tour()`, and the clearing is fitted to the largest of `areasOf()`. Utah and Japan keep `camera()` and one area: their travel can have gaps longer than `AREA_KM`.
- `tour()` moves between views frozen at the move's start and end, centred on the time the path changes area. For up to half a second each side, the path's head can be out of view.
- A chosen file must cause no request. The button waits for the map and the landmarks. Never add a Worker file or a dynamic `import()`: each is a request.
- Errors from `readTimeline()` are fixed words. Never show or log an error that could quote the file.
- Each refusal has a help id, a heading in `public/guide.html`. The guide's export steps repeat those in `index.html`, with the date they were checked. Change both.
- A failure while putting a file's travel on the map goes to `show()`, never to the file's words. `show()` turns the file button off for good.
- MapLibre keeps a custom layer whose `onAdd` threw, so the overlay's other methods do nothing until its setup has finished.
- After work that holds the page up, call `restartClock()`. Chrome may stamp the next frame with a time from before the work ended.
- A long history has 100,000s of points: never spread them into a function call, or search all of them for each one.
- A file's travel is cleaned in this order (`travelIn()`): GPS errors, region, stops, thinning. Errors first, so a far one adds no day. Stops before thinning, which keeps their points.
- The export steps are a `<dialog>` closed by `close()`, not a form: a sandboxed page blocks forms. `main.ts` wires it before anything is awaited, so it works without a map.
- CI also runs `pnpm check` in a copy of the repository with no `.git`. A test that needs git makes its own repository.
- CI's fonts have other widths than yours. In a browser test that checks whether text fits, leave a few pixels to spare.
- A visitor's file has its own, smaller clearing distances (`fitted()`), which the overlay and landmarks take. `pace()` keeps the region's.
- The follower jumps the camera in every frame, which swallows a wheel's zoom: `follow.ts` hears the wheel itself, in the capture phase.
- The map's minimum zoom may be below the region's, so that statewide travel fits a small phone.
- `_headers` lets a page load from its own host only, and every browser test runs under it. Never add `unsafe-eval` or another host. Cloudflare reads the file; it is never served. A new page also needs its own `no-transform` rule there, or Cloudflare adds its scripts to it.
- The map moves in every frame of a playing replay. A browser test takes hold of it first (`held()`, `wholeRegion()`), and `drawn()` looks right after a `render` event: between frames the map never counts as loaded.
- MapLibre keeps a name where it last fitted. A test of a name's place hides and shows the icons after it moves the map.
- Safari gives a wake lock only after one request made during a tap. Keep that request synchronous in `awake.ts`: an `await` before it loses the tap. The tests only model this rule.
- `pace()` puts a trip's rest at the same second as the next trip's first point. Tell areas apart by the order of the points, never by their seconds.
- Every leg of the clearing is drawn again in each frame. Eight made-up years came to 3,700 legs, and the owner's phone and file run at 60 fps. If another phone is slow, draw the clearing at 6 to 12 texels, or leave out legs that repeat an earlier one.
- At 360 x 640, the refusal of an empty export leaves the map only about 6 px above half the height. Longer words in the panel break `timeline-import` AC-6.
- In browser tests, `site.damage()` serves one file badly (missing, broken off, short or held halfway), and `projected()` finds a place on the world map, where it can be on screen more than once.
- A cloud machine draws at most two real Chrome pages well at once.
