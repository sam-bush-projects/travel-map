---
spec: docs/specs/replay-prototype.md
---

# replay-prototype: handoff

## Plan

Approved 2026-12-26 by Sam. Changed and approved again the same day: all of Utah, lower detail, a light street-map look. **All of Utah** below wins over the older Moab text in this plan.

### All of Utah

- **Region:** longitude -114.1 to -109.0, latitude 36.95 to 42.05. No terrain, hills or contours. The Moab tiles and `fetch/terrain.mjs` go.
- **Distances:** clear within 15 km, dark at 25 km. Landmarks light within 15 km. A jump is still over 50 km, so no road leg may be longer.
- **Data:** `fetch/utah.py`, run by hand with `uv run`, reads Overture parquet from its public S3 bucket and writes `state`, `parks`, `water`, `roads` and `towns` as `public/data/<name>.json`, about 2 MB. It also builds the made-up `journey.json` along real roads.
- **Style:** GeoJSON sources named after the files. Labels use the device's own fonts, so there is no `glyphs` URL. `overlay` stays the last layer.
- **Path:** blue, so it shows on light ground.
- **Credits:** © OpenStreetMap contributors, Overture Maps Foundation. TomTom too, if any road kept comes from it.
- **Failed data:** the alert says part of the map is missing, and the replay carries on.
- **Two pull requests:** Sam chose to split slice 3. First the spec, this plan and `fetch/utah.py`. Then the map, its data and its tests, with AC-4's new distances.

### Step 4: icons

Worked out on 2026-12-26, inside the approved spec.

- **Rules:** `LANDMARK_KM = 15` in `rules.ts`. `src/domain/icons.ts` exports `stopLitFrom(timeline, stop)`, `landmarkLitFrom(timeline, place)` and `isLit(litFrom, second)`. The first two return a replay second, or `Infinity` for never.
- **A stop** lights at the replay second of its `start`. A start before the journey lights at 0, one after its end never.
- **A landmark** lights the moment the path's head first comes within 15 km. A jump counts only where it lands.
- **One jump rule:** `legsOf(timeline)` in `replay.ts` returns the ground legs, `{ a, b }` with `a = b` for the start and a jump. `clearnessAt()`, `landmarkLitFrom()` and the overlay all use it.
- **Stops are stays (AC-2):** `buildTimeline()` adds a path point at the start and the end of each stop of `STAY_HOURS` or more that lies within the journey's times, so such a stop takes at most 1 s even when the path has no points there.
- **Drawing:** `src/icons.ts` adds one GeoJSON source `icons` and one symbol layer `icons`, above `overlay`, again on each `style.load`. Each feature has a `kind` (`stop`, `peak`, `park` or `sight`), `lit` and a `name`, empty until lit. The data is set again when an icon lights or goes dark: a faint icon with no name, or a full icon with its name. Stops at the same place share the icon that lights first. Pictures are our own, drawn on a canvas.
- **Data:** `fetch/utah.py` writes `stops` into `journey.json`, one for each stay, and 22 well-known places into `landmarks.json` (`name`, `kind`, points only), from the same release. `park-names` goes: landmarks name the parks.
- **Failed `landmarks.json`:** the page says part of the map could not be loaded, and the replay and the stop icons carry on.

### Step 5: controls

Worked out on 2026-12-26, inside the approved spec.

- **Page:** `index.html` holds a `<fieldset id="controls" disabled>` under the map, never over it, so the credits stay in view: a button named `Play` or `Pause`, a range input named `Replay position` (0 to 60, `step="any"`, `aria-valuetext` is the date) and an `<output>` with the date. It is enabled on the map's `load`, and disabled again when the replay can't be shown. The page fills the screen with no scrolling.
- **Date:** the journey time at the replay moment, as `Apr 3, 2025` (`en-US`, `dateStyle: "medium"`, `timeZone: "America/Denver"`).
- **Clock:** `src/controls.ts` owns the replay second and the frame loop. It adds up the time between frames, only while playing, and starts afresh when the tab is hidden or shown. Every change of the second, by the clock or the slider, takes the same path: position, icons, slider, date, repaint.
- **Dragging** pauses the replay. `Play` goes on from there, or from the start when at the end. The replay pauses itself at the end.
- **Reduced motion:** the second starts at 60, paused, so the first paint is already clear. `Play` still works.
- **Frame counter:** with `?fps=1`, a corner reads `Median 58 fps`: the median over the frames of the current replay, without pauses or hidden time. It starts again when the replay starts over. Without `?fps=1` it isn't on the page.
- **Tests:** `controls.e2e.test.ts` for AC-9 and AC-10, and an AC-11 test that the counter shows a number with `?fps=1` and is absent without it. The rate itself is judged on the phone.
- **Two pull requests**, because the tests alone are over 400 lines. First the shared browser-test helpers (`test/page.ts`), which now sample pixels only inside the map's own box, and this plan. Then the controls with their tests.

### The five steps

Each step is one pull request, except 3 and 5, which are two each.

| Step | What you get                                                            | Criteria           | Est. lines | What proves it                                         |
| ---- | ----------------------------------------------------------------------- | ------------------ | ---------- | ------------------------------------------------------ |
| 1    | A dark terrain map of Moab with a made-up path clearing it              | AC-1, AC-4, AC-7   | 560        | `replay.test.ts`, `reveal.test.ts`, `site.e2e.test.ts` |
| 2    | Long stays shortened, flights drawn as faint arcs, bad journeys refused | AC-2, AC-3, AC-6   | 230        | `replay.test.ts`, `journey.test.ts`                    |
| 3    | Contours, water, parks, roads and map credits                           | AC-8               | 300        | `site.e2e.test.ts`                                     |
| 4    | Icons for stops and landmarks that light up                             | AC-5               | 250        | `icons.test.ts`                                        |
| 5    | Play, pause and slider, reduced motion, frame counter                   | AC-9, AC-10, AC-11 | 310        | `controls.e2e.test.ts`, then your phone                |

### How it is built

- **Package:** `packages/web`, a static site using MapLibre 6.23.1 and Vite 8.4.6. Browser tests use Playwright with Chrome.
- **Rules kept apart from drawing:** `src/domain/` holds the constants, replay timing, clearing distances, journey checks and icon timing. None of it touches the page, so it is quick to test.
- **The dark layer:** drawn inside the map's own graphics layer, so it moves in the same frame as the map. The path is uploaded once. A small mask is redrawn when the replay moment changes, so dragging back works.
- **Map data:** one script fetches Overture data. It is run by hand, never in automated checks.

### Defaults this plan uses

1. Step 1 may pass the 400-line target, because it has to touch every part. If it passes the 600-line cap, I stop and ask.
2. The plan is saved in the repo as `docs/handoffs/replay-prototype.md`, in its own small pull request with the spec.
3. Ground is fully clear within 2 km of the path and fades to dark at 3 km.
4. Icons that are not lit yet show faintly.
5. Flying over a landmark does not light it.
6. If the private link can't take `?fps=1`, a second private page shows the frame counter.

### Risks

- **Private link:** it may not accept this many small files. Tested before step 1 is built.
- **MapLibre 6 is a recent major version.** Its custom layer is checked first.
- **Step 1 preview:** the path pauses on quiet days until step 2 shortens them.
- **Phones may drop the graphics when the page is in the background.** Checked on Sam's phone.
- **Credits:** map data credits must be visible. Exact wording is confirmed at the source.

### Details for the agents

- **Test titles:** inside `describe("replay-prototype")`, one `it("AC-n: …")` per criterion or case.
- **Domain modules** (`packages/web/src/domain/`): `rules.ts` (constants), `geo.ts` (Mercator, km distance), `replay.ts` (`buildTimeline()`, `positionAt()`), `reveal.ts` (`clearness()`, `clearnessAt()`), `journey.ts` (`parseJourney()`, slice 2), `icons.ts` (`litFrom()`, `isLit()`, slice 4). No DOM, MapLibre or clock in them. `src/main.ts` owns the frame loop.
- **Overlay** (`src/overlay.ts`): one MapLibre custom WebGL2 layer. The path buffer is uploaded once. A mask pass draws travelled segments as soft capsules into a 1024×1024 texture with MAX blending, cleared and redrawn when the replay second changes. Then a dark quad with alpha `0.93 × (1 − mask)`, then the trail glow and head dot. Shader distances come from `rules.ts` as uniforms.
- **Layer order:** base map, dark, arcs and trail, icons.
- **Phone settings:** `pixelRatio` at most 2, antialias off, rotation, pitch and world copies off, `fadeDuration` 0. Repaint only while playing or dragging.
- **Relative URLs only:** the site is served under a sub-path. Vite `base: "./"`; data URLs built from `document.baseURI`, because a blob worker can't resolve relative ones.
- **e2e:** `test/browser.ts` builds to a temp directory, serves it under a sub-path on 127.0.0.1, and launches Chrome from `CHROME_PATH`, or `/usr/bin/google-chrome`, with software WebGL2. The page exposes `globalThis.travelMap = { map, replay }`. No e2e test asserts frame rate.
- **Sensitive path:** `packages/web/fetch/` needs `/security-review` before the push.
- **Slice 1 timing** is linear in journey time. Slice 2 shortens stays.
- **Root `AGENTS.md`** must stay under 200 lines and 18,000 bytes. Edit lines, add none.
- **View:** still map first, showing the whole region. Following the path is judged after Sam tries slice 1.

## Slices

| #   | State       | Branch                           | PR       |
| --- | ----------- | -------------------------------- | -------- |
| 1   | merged      | replay-prototype-slice-1         | #5       |
| 2   | merged      | claude/project-thread-9pdq21     | #7       |
| 3   | merged      | claude/project-thread-bljsjk-map | #10, #11 |
| 4   | merged      | claude/project-thread-lhhe84     | #35      |
| 5   | in progress | claude/project-thread-m2tgi8     |          |

## Next session

Start line: `Build slice 5 of docs/specs/replay-prototype.md`, in a new session from latest main.

The shared test helpers (`test/page.ts`) ship first. After that only the controls and their tests are left.

Read: this file and the spec.

Lessons:

- Add the overlay on `style.load`, never on `load`: MapLibre paints before `load`, and it drops custom layers when the graphics context is lost.
- The Utah map data is about 2 MB, under its 4 MB limit. `fetch/utah.py` asserts both that limit and the 50 km road legs.
- `positionAt()`, `clearnessAt()` and the overlay must agree when points share a time. Change them together.
- A name hidden by opacity still takes room and pushes town names away. Leave the name empty instead.
- `icons.update()` runs with each frame. Slice 5 must call it after a drag too, so icons go dark again.
- Slice 5 should pause the replay clock while the tab is hidden, so it doesn't jump ahead.
- Slice 3 shipped as two PRs, because the tests, the data script and the look were about 660 lines together.
- Town labels are dark text. Tests hide symbol layers before they sample brightness. They serve their own `landmarks.json`, so no icon sits on a sample.
- Slice 1 broke the line cap because the overlay is about 230 lines. Expect the same for any drawing code.
