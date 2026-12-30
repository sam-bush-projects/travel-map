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
- **Source:** `pmtiles` 4.5.0. `W/src/world.ts` (new) serves the file from memory through `addProtocol`, and refuses a file whose header points past its end. `WORLD` in `regions.ts`, kept out of `REGIONS` until slice 6, with new fields `map` and `credits`. `worldStyle()` in `style.ts`. `main.ts` shows the loading words before `fileChooser()` reads the status. `import.ts` says "Your travel: N days." on the world.
- **Placeholder:** the page plays Utah's made-up journey until slice 6.

**Slice 2** (made more exact 2026-12-30, before its tests)

- **AC-7 (e2e):** one made-up path with a 44 km leg running north at the equator, one at 65° north, a diagonal leg and places far apart, so that the travel spans the world. Hide every layer but the background and the overlay. Find the half-bright point each side of each straight leg, in km on the ground: equal within 5%, and as `clearness()` says. Along the diagonal leg's half-bright line, at zooms 4, 7 and 9, brightness hardly varies.
- **AC-8 (e2e):** `fourContinents()` at 360 and 1280 px, second 60: `allInView()` (moved from `replay-zoom.e2e.test.ts` to `page.ts`), and ground 10 px to each side of the path is clear.
- **`overlay.ts`:** draw the clearing in screen space each frame, for every region, as the trail is. The mask, its area and its forward-only building go. Each fragment works out the km in a Mercator unit at its own latitude, as `kmToLeg()` does. The quad reaches far enough for its end nearest the pole.
- **Least size:** `LEAST_CLEAR_PX = 10` in `rules.ts`, for the world only (0 elsewhere). It stretches the clearing and its edge together.
- **Speed:** a clearing 600 px wide for each of 100,000 legs is too much to fill. Draw it into a smaller texture: halve its size until the edge is 12 to 24 texels from the path. Store the distance through the edge (0 to 1, a straight ramp), and apply `smoothstep` after the texture is read: a ramp survives being enlarged, a curve does not. Measure frames with a dense file, before and after.
- **`main.ts`:** `map.setTransformConstrain()` for the world only, set once the map is made. It replaces all of MapLibre's own limits, so clamp the zoom to the map's own least and closest (`follow.ts` moves the least), and keep the centre in the world.

**Slice 3** (made more exact 2026-12-30, before its tests)

- **AC-4, AC-5, AC-6 (unit):** `W/test/worldwide-map.test.ts`. **AC-4 also in the browser:** with `fourContinents()`, the middle of each stretch shows its own place only, and second 60 shows all four. Only that proves that `main.ts` uses the new view.
- **`domain/areas.ts` (new):** `areasOf(timeline): Timeline[]`. A new area starts where two points in a row are more than `AREA_KM = 300` apart by `kmBetween()`. Each area is a timeline of its own points with their times unchanged, so `camera()` takes it as it is.
- **Scenes:** each has a start and the areas it shows. Two scenes meet where one area ends and the next starts (halfway through a flight that takes time). A move takes 1 second, centred there, so a scene lasts at least 4 seconds to be held for 3. A long area is a scene of its own, with `camera()` of that area. A shorter one shares one still view with those after it, until 4 seconds have passed. If the area then on screen has 4 seconds or more left, it gets its own close scene: a stop between two flights must not keep a long trip far away.
- **The end:** the view of everything is still for seconds 57 to 60, so its move is centred on 56.5. It starts sooner when what is left before it is too short for a scene.
- **`tour(timeline, clearKm)` in `camera.ts`:** the view at each replay second. A move follows van Wijk and Nuij's smooth zoom and pan: out, across and in, not a rush over the ground.
- **`fitted(region, ...areas)`:** the longer side of the largest area, before any share a view. With one timeline it does what it did.
- **`main.ts`:** `tour()` and `areasOf()` when `region.map` is set. Utah and Japan keep `camera()` and the undivided `fitted()`: their tests have gaps over 300 km.

**Slice 4** (made more exact 2026-12-30, before its tests; split from the Pacific, now slice 5, to stay under the size cap)

- **AC-9 (unit):** `W/test/worldwide-map.test.ts`, from a file's text to the date of each frame. **In the browser:** the dates shown for travel in Japan and California.
- **Offsets:** `Point` gets `offset?: number`, in minutes ahead of UTC, set by `readTimeline()` from the text of each time (`+09:00`; `Z` is 0). A date and time with none is read as UTC, with offset 0: `Date.parse` alone takes the browser's zone.
- **iPhone paths** are written in UTC (`Z`), and only visits and trips have the local offset. So an iPhone path's points in `Z` take the offset of the point nearest in time that has one, or 0 when the file has none. A path whose start has an offset of its own keeps it.
- **Stops** get the offset of their start, and `withStops()` passes it on. `along()` keeps the offset of the point left until the next is reached.
- **`domain/dates.ts` (new):** `clockOf(timeZone?)` returns a function from a point to its local clock time, as ms read as if UTC. With a zone, the zone's clock (worked out once a quarter hour, as now). With none, the point's own offset. Three users: the date shown (`controls.ts`), the days counted (`inRegion()`) and pace's days that start at 4 am. So `byQuarterHour()` moves there from `travel.ts`.
- **`Region.timeZone` is optional.** The world has none: the file's own dates. Utah and Japan keep theirs, as their approved specs say.

**Slice 5** (made more exact 2026-12-30)

- **AC-10 (unit):** the end view for Japan and California spans the Pacific, a Fiji drive is one unbroken path, and a stop moves with its points. **In the browser:** both sides of 180° clear at once, for that travel and for the drive. The failing tests are written: `backup/worldwide-map-pacific/tests-pacific.patch` in the project files, to apply on main after slice 4 with `patch -p0`. A rough trial passed them all.
- **`domain/unroll.ts` (new):** `unrolled(journey): Journey`. Finds the widest gap in longitude, the one across 180° included, and adds 360 to every longitude west of the cut (points and stops). When the gap across 180° is widest, nothing changes. In `travelIn()`, after `inRegion()` and before the stops and thinning, for every region: in Utah and Japan it changes nothing. After it, longitudes may be up to 540, and `apart()`, `camera()` and `fitted()` are right across the line as they are.
- **The map:** `renderWorldCopies` for the world only. Its constrain function wraps the centre's longitude into ±180 (`LngLat.wrap()`), in place of the clamp.
- **`overlay.ts`:** the dark is a quad over the whole screen, not over the world. The path and its clearing are drawn once for each copy of the world whose path is near the view, with the matrix moved by whole worlds, so every copy on screen agrees. Copies out of view cost nothing.
- **Tests that follow:** those that look for a path at its own longitude take the copy nearest the middle of the map, and distances use `kmBetween()`.

**Slice 6** (made more exact 2026-12-30, before its tests)

- **AC-11 (e2e, 360 x 640 and 1280 x 720):** with no query, the title is the world's, the replay plays, and the status says that the journey is made up. Links named "Utah" and "Japan" are at least 44 px high, on the screen, and lead to `./?region=utah` and `./?region=japan`. Each of those pages links to the world (`./`) and to the other. On all three pages and in the guide, no words say that only Utah and Japan can be shown. The map keeps half the height, and nothing scrolls sideways (both from `public-launch` AC-6).
- **AC-11 (e2e):** dragged as far as it goes, north and south, the world map shows nothing beyond the world's edge (85.06°) when the world is taller than the view.
- **AC-11 (unit):** the committed `W/public/data/world/journey.json` is accepted by `parseJourney()`, has travel on six continents, no leg across the date line, no ground leg over 50 km (each jump is a flight over 300 km), and `tour()` holds each area for 3 seconds.
- **AC-12 (e2e, no JavaScript):** the privacy page links to `https://www.naturalearthdata.com`, and says that every visitor downloads the same world map.
- **AC-13:** live. A row in `docs/setup.md`: the front page, airplane mode, the owner's file, `?fps=1`, a median of 30 or more.
- **`regions.ts`:** `REGIONS = [WORLD, UTAH, JAPAN]`. `regionFrom()` gives the world when the address names no region it knows. The world's folder is `data/world/`, its map `world.pmtiles`.
- **Links:** `#other` becomes a `<nav aria-label="Maps">` at the top right, with one short link for each other map, no wider than 172 px and no lower than 64 px. As written in `index.html` it is the front page's. `main.ts` turns the link to the page's own map into "World", to `./`.
- **Words:** the `.regions` sentence goes, with its style and its line in `main.ts`. `import.ts` needs little: with the world in `REGIONS`, a refusal on Utah's or Japan's page names the world map, and Japan's or Utah's when the travel is there (`timeline-import` AC-6). When no map can show the file's travel: "Your file has no travel that the maps can show.", with the help `no-travel`. `guide.html` twice, and `privacy.html`.
- **The journey:** `W/fetch/world_journey.py`, a `uv` script like Utah's, along Natural Earth's roads at v5.1.2: San Francisco to Denver, Buenos Aires to Santiago, Lisbon to Rome, Cape Town to Victoria Falls, Bangkok to Singapore, Sydney to Cairns, with a flight between each. It never crosses the date line, so `load()` needs no `unrolled()`. It keeps the 40 km clearing and `buildTimeline()`.
- **The edge:** the constrain function in `main.ts` also keeps the view inside the world north and south, or the world inside the view when it is the smaller.
- **Tests that follow:** `routed()` also serves the world's journey. `public-launch` AC-6 goes: its spec's criterion is struck through, as `worldwide-map` says. Its AC-8 and `timeline-import` AC-6 expect "either map" for travel elsewhere: now the refusal names the world map.
- **Not touched:** `docs/specs/worldwide-map.md`, so that the PR changes one spec file only.

**Answers**

1. Utah's existing tests move to `?region=utah` in a small tests-only PR before slice 6.
2. public-launch slice 2 is built as approved. Slice 6 here then strikes its AC-6, as this spec says.
3. Pacing keeps the region's own 40 km for the world.
4. Show Sam a picture of each new look: slices 2, 3 and 6.

## Slices

| #   | State     | Branch                         | PR  |
| --- | --------- | ------------------------------ | --- |
| 1   | merged    | `claude/project-thread-6oycgd` | 98  |
| 2   | merged    | `claude/project-thread-mq32kq` | 102 |
| 3   | merged    | `claude/project-thread-mvqfdi` | 103 |
| 4   | merged    | `claude/project-thread-mn162l` | 110 |
| 5   | merged    | `claude/project-thread-ckjm2q` | 112 |
| 6   | in review | `claude/project-thread-237zav` |     |

## Next session

Start line: `Record worldwide-map AC-13 and close docs/specs/worldwide-map.md`, in a new session from latest main.

Now: slices 1 to 5 are merged. Slice 6 is built on `claude/project-thread-237zav`: `pnpm check` and all browser tests pass, and its PR is next. Next action, once it is merged and published: Sam does the AC-13 check on the front page (`docs/setup.md`). Then mark slice 6 merged, record the result in the spec, set the spec to `implemented`, move the lessons below that still apply to `packages/web/AGENTS.md`, and delete this file. Open: Sam has been asked whether the dates abroad are right in a real file, with no answer yet.

Read: the spec, this plan and the Gotchas in `packages/web/AGENTS.md`.

Lessons:

- Two real Chrome pages at once is the most a cloud machine draws well.
- `site.damage()` in `test/browser.ts` serves one file badly: missing, broken off, short or held halfway.
- Every leg of the clearing is now drawn again in each frame. Eight made-up years came to 3,700 legs, as `pace()` leaves out routine days. In software drawing at phone size, a late frame took 87 ms on the world map (39 before) and 102 ms on Utah (81 before). Sam's own phone and file ran at 60 fps on 2026-12-30, so nothing more is needed. If another phone is slow, draw at 6 to 12 texels, or leave out legs that repeat an earlier one.
- `pace()` repeats a trip's last point as its rest, at the same second as the next trip's first point. Tell areas apart by the order of the points, never by their seconds.
- `areasOf()` measures gaps with `kmBetween()`, which is right across the date line. `camera()` and `fitted()` are right only for a journey that has been through `unrolled()`, as `travelIn()` does.
- On the world map a place can be on screen more than once, and a longitude can be over 180. In browser tests use `projected()` in `test/page.ts`.
- The dates are as good as the offsets in the file. No source says for certain that a phone writes the offset of the place, not its own at the time of export. If Sam sees wrong dates abroad, look at Android's `startTimeTimezoneUtcOffsetMinutes` first.
- Tests count towards the 600-line cap: write them with that in mind.
- At 360 x 640, the refusal of an empty export leaves the map only about 6 px above half the height. Longer words in the panel break `timeline-import` AC-6.
