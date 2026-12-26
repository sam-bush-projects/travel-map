---
spec: docs/specs/replay-prototype.md
---

# replay-prototype: handoff

## Plan

Approved 2026-12-26 by Sam.

### The five steps

Each step is one pull request.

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
- **Terrain:** 90 height tiles, about 6 to 9 MB, stored in the repo. Close-up detail beyond that is stretched, to stay within the 15 MB limit.
- **Other map data:** one script fetches Overture data and builds contours. It is run by hand, never in automated checks.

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
- **Credits:** OpenStreetMap and terrain credits must be visible. Exact wording is confirmed at the source.

### Details for the agents

- **Test titles:** inside `describe("replay-prototype")`, one `it("AC-n: …")` per criterion or case.
- **Domain modules** (`packages/web/src/domain/`): `rules.ts` (constants), `geo.ts` (Mercator, km distance), `replay.ts` (`buildTimeline()`, `positionAt()`), `reveal.ts` (`clearness()`, `clearnessAt()`), `journey.ts` (`parseJourney()`, slice 2), `icons.ts` (`litFrom()`, `isLit()`, slice 4). No DOM, MapLibre or clock in them. `src/main.ts` owns the frame loop.
- **Overlay** (`src/overlay.ts`): one MapLibre custom WebGL2 layer. The path buffer is uploaded once. A mask pass draws travelled segments as soft capsules into a 1024×1024 texture with MAX blending, cleared and redrawn when the replay second changes. Then a dark quad with alpha `0.93 × (1 − mask)`, then the trail glow and head dot. Shader distances come from `rules.ts` as uniforms.
- **Layer order:** base map, dark, arcs and trail, icons.
- **Phone settings:** `pixelRatio` at most 2, antialias off, rotation, pitch and world copies off, `fadeDuration` 0. Repaint only while playing or dragging.
- **Relative URLs only:** the site is served under a sub-path. Vite `base: "./"`; data URLs built from `document.baseURI`, because a blob worker can't resolve relative ones.
- **e2e:** `test/browser.ts` builds to a temp directory, serves it under a sub-path on 127.0.0.1, and launches Chrome from `CHROME_PATH`, or `/usr/bin/google-chrome`, with software WebGL2. The page exposes `globalThis.travelMap = { map, replay }`. No e2e test asserts frame rate.
- **Terrain data:** z8 to z11, 90 terrarium tiles, fetched by `packages/web/fetch/terrain.mjs` and added to `.prettierignore`. The `fetch/` folder is a sensitive path, so `/security-review` runs before the push.
- **Slice 1 timing** is linear in journey time. Slice 2 shortens stays.
- **Root `AGENTS.md`** must stay under 200 lines and 18,000 bytes. Edit lines, add none.
- **View:** still map first, showing the whole region. Following the path is judged after Sam tries slice 1.

## Slices

| #   | State       | Branch                       | PR  |
| --- | ----------- | ---------------------------- | --- |
| 1   | merged      | replay-prototype-slice-1     | #5  |
| 2   | in review   | claude/project-thread-9pdq21 |     |
| 3   | not started |                              |     |
| 4   | not started |                              |     |
| 5   | not started |                              |     |

## Next session

Start line: `Build slice 3 of docs/specs/replay-prototype.md`, in a new session from latest main.

Read: this file and the spec.

Lessons:

- Add the overlay on `style.load`, never on `load`: MapLibre paints before `load`, and it drops custom layers when the graphics context is lost.
- Terrain takes 10.2 MB of the 15 MB data limit. Slice 3 has under 5 MB for the other layers.
- `positionAt()`, `clearnessAt()` and the overlay must agree when points share a time. Change them together.
- Slice 4 should count `stops` as stays: `buildTimeline()` only looks at points today.
- Slice 5 should pause the replay clock while the tab is hidden, so it doesn't jump ahead.
- Slice 1 broke the line cap because the overlay is about 230 lines. Expect the same for any drawing code.
