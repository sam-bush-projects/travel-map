---
spec: docs/specs/worldwide-map.md
---

# worldwide-map: handoff

## Plan

Reviewed 2026-12-30 by the main session. W is `packages/web/`. Unit tests: `W/test/worldwide-map.test.ts`; browser tests: `W/test/worldwide-map.e2e.test.ts`. The trial's script, `tippecanoe` options, source patch and packed file are in the project files, under `previews/worldwide-map-source/`.

**Slice 1**

- **AC-1 (e2e):** the test server can hold back or break off half of one file (`W/test/browser.ts`). With half the map sent, the button is off and the status says the map is loading. Then exactly one `.pmtiles` request of at most 10,000,000 bytes, no other region's map files, every request on the site's own host, and land, water, roads, borders and names each change the picture.
- **AC-2 (e2e):** a made-up file with midday paths in Utah, London, Cape Town and Sydney, two days each (`W/test/made-up-timeline.ts`). Offline before the choice: "Your travel: 8 days.", all four places replay, and jumps at zooms 0 to 11 ask for nothing.
- **AC-3 (e2e, three cases):** missing, broken off, and complete but short. The alert says the map could not be loaded, and the button stays off.
- **Data:** `W/fetch/world.py`, one `uv` script with exact versions and Natural Earth at a tag or commit, never `master`. It fails over 10 MB. Output: `W/public/data/world/world.pmtiles`, layers `ground`, `borders`, `water`, `areas`, `roads`, `towns`.
- **Source:** `pmtiles` 4.5.0. `W/src/world.ts` (new) serves the file from memory through `addProtocol`, and refuses a file whose header points past its end. `WORLD` in `regions.ts`, kept out of `REGIONS` until slice 5, with new fields `map` and `credits`. `worldStyle()` in `style.ts`. `main.ts` shows the loading words before `fileChooser()` reads the status. `import.ts` says "Your travel: N days." on the world.
- **Placeholder:** the page plays Utah's made-up journey until slice 5.

**Slice 2**

- **AC-7 (e2e):** legs at the equator and 65° north. Find the half-bright point each side, in km: equal within 5%. Along a diagonal edge, brightness hardly varies. **AC-8 (e2e):** 360 and 1280 px at second 60; move `allInView()` to `page.ts`.
- `overlay.ts`: draw the clearing in screen space each frame, as the trail is, with each fragment's own latitude. A least size in pixels for the world only (10; 0 elsewhere). Measure frames with a dense file here, not after slice 5.
- `transformConstrain` for the world only. It replaces all of MapLibre's own limits, so clamp the zoom and keep the centre in the world.

**Slice 3**

- **AC-4, AC-5, AC-6 (unit):** new `domain/areas.ts` (split over 300 km, then join areas shown under 3 seconds) and `tour()` in `camera.ts`. `fitted()` takes the largest area. Utah and Japan keep `camera()` and the undivided `fitted()`: their tests have gaps over 300 km.

**Slice 4**

- **AC-9, AC-10 (unit, and a browser check across 180°):** keep each time's offset on its point; `Date.parse` takes a time with none as the browser's zone, so add `Z`. New `domain/dates.ts`. New `domain/unroll.ts` cuts the map at the widest gap, before thinning. Try world copies with the overlay first: it is the least certain step.

**Slice 5**

- **AC-11, AC-12 (e2e), AC-13 (live, a row in `docs/setup.md`):** `regionFrom("")` becomes the world, `?region=utah` Utah. A made-up world journey, links between the three maps, refusals that point to the world, the privacy page.

**Answers**

1. Utah's existing tests move to `?region=utah` in a small tests-only PR before slice 5.
2. public-launch slice 2 is built as approved. Slice 5 here then strikes its AC-6, as this spec says.
3. Pacing keeps the region's own 40 km for the world.
4. Show Sam a picture of each new look: slices 2, 3 and 5.

## Slices

| #   | State       | Branch                         | PR  |
| --- | ----------- | ------------------------------ | --- |
| 1   | in review   | `claude/project-thread-6oycgd` |     |
| 2   | not started |                                |     |
| 3   | not started |                                |     |
| 4   | not started |                                |     |
| 5   | not started |                                |     |

## Next session

Start line: `Build slice 2 of docs/specs/worldwide-map.md`, in a new session from latest main.

Now: slice 1 is built on branch `claude/project-thread-6oycgd`, `pnpm check` and all browser tests pass, nothing uncommitted. Next action: merge slice 1, then the failing tests of slice 2.

Read: the spec, this plan and the Gotchas in `packages/web/AGENTS.md`.

Lessons:

- Two real Chrome pages at once is the most a cloud machine draws well.
- `site.damage()` in `test/browser.ts` serves one file badly: missing, broken off, short or held halfway.
- The clearing is blocky when travel is worldwide, and a phone can't zoom out to the whole world, until slice 2.
- public-launch slice 2 puts a sentence about Utah and Japan in `index.html`, which the world page shares. It must not show there. `public/guide.html` says it twice more: slice 5 changes those too, and the help under `other-places`.
- At 360 x 640, the refusal of an empty export leaves the map only about 6 px above half the height. Longer words in the panel break `timeline-import` AC-6.
