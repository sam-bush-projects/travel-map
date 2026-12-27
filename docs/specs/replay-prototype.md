---
status: implemented # draft | approved | implemented | superseded
phase: product
packages: [web]
---

# replay-prototype: a dark map that clears as a made-up path replays

## Problem

The app stands or falls on one moment: the map starts dark, a glowing path moves across it, and the world appears. Nobody has seen that yet, so we don't know if it feels like exploring or runs smoothly on a phone. This prototype answers both for one region, before any work on reading real exports.

## Scope

**In:**

- A new package, `packages/web`: a static site that works on phones and computers.
- One region, the state of Utah, with real water, parks, main roads, town names and landmarks, stored with the site. Low detail: no terrain, contours or small roads.
- One made-up journey across the state, covering several months.
- The replay: about 60 seconds, a glowing path, a clearing dark, icons that light up, play, pause and a timeline slider.
- A light, flat street-map look, familiar from everyday map apps: pale land, green parks, blue water, yellow highways, a blue path. Our own colours and art: no Google, Zelda or Nintendo names, icons or branding.

**Out:** (each item says where it goes instead)

- Reading Google Timeline files → the next spec, `timeline-import`.
- Saving in the browser, sharing a picture, hiding home, the date picker → a later spec.
- The worldwide map and its hosting → a later spec.
- 3D terrain, video, live tracking → not in the first version.

## Behaviour

- The page opens on a dark map. The replay starts by itself and can be paused, resumed and dragged to any moment.
- A **journey** is an ordered list of points (`time`, `lon`, `lat`) and a list of stops (`start`, `end`, `lon`, `lat`, `label`).
- The replay lasts 60 seconds whatever the journey's length. Days with no travel are shortened.
- What is lit depends only on the replay moment. Dragging back makes later places dark again.
- Ground within 15 km of the travelled path is clear, fading to dark at 25 km. The rest stays dark, with only a faint hint of the map.
- When part of the map data fails to load, the page says so and the replay carries on.
- A jump of more than 50 km between two neighbouring points, such as a flight, is drawn as a faint arc and clears nothing.
- A stop lights up when the path reaches it. A landmark lights up when the path passes within 15 km.
- A bad journey is refused with a message that names the first bad point. The page never shows a blank map without a reason.
- The page loads nothing from other hosts.
- These distances and the 60 seconds are constants in one domain module, so they are easy to tune.

## Acceptance criteria

- **AC-1:** Given a journey, when the replay position is asked for at 0 s, 60 s and moments between, then it returns the first point, the last point and positions that never go back in journey time. — `packages/web/test/replay.test.ts`
- **AC-2:** Given a journey with a 10-day stay in one place, when the timeline is built, then that stay takes at most 1 s of the 60 s. — `packages/web/test/replay.test.ts`
- **AC-3:** Given two neighbouring points more than 50 km apart, when the path is built, then that part is marked as a jump and clears no ground between them. — `packages/web/test/replay.test.ts`
- **AC-4:** Given a replay moment, when the cleared ground is computed, then a place 10 km from the travelled path is clear, a place 30 km away is dark, and an earlier moment never clears more than a later one. — `packages/web/test/reveal.test.ts`
- **AC-5:** Given stops and landmarks, when the replay reaches a stop or passes within 15 km of a landmark, then that icon is lit from that moment on, and unlit at any earlier moment. — `packages/web/test/icons.test.ts`
- **AC-6:** Given a journey that is empty, has times out of order or has a coordinate out of range, when it is loaded, then it is refused with a message naming the first bad point. — `packages/web/test/journey.test.ts`
- **AC-7:** Given the built site in a real browser, when it opens, then the map draws, the path moves within 5 s, and every request goes to the site's own host. — `packages/web/test/site.e2e.test.ts`
- **AC-8:** Given the built site, when the map has loaded, then the state border, water, parks, main roads and town names are all drawn, and the map data credits are visible. Given a map data file that fails to load, then the page says part of the map is missing and the replay carries on. — `packages/web/test/site.e2e.test.ts`
- **AC-9:** Given the built site at 360 px and 1280 px wide, when the replay is paused, dragged and resumed, then the date shown follows the slider, every control is at least 44 px tall, and the page never scrolls sideways. — `packages/web/test/controls.e2e.test.ts`
- **AC-10:** Given a visitor whose device asks for reduced motion, when the page opens, then the replay is paused at the end with the travelled map already clear. — `packages/web/test/controls.e2e.test.ts`
- **AC-11 (live procedure):** Given the prototype link on the owner's phone, when the owner opens it with `?fps=1` added and watches one full replay, then the counter reads a median of 30 or more, and the owner answers "does this feel like exploring?" with yes or a list of changes. — results recorded below after merge.

## Slices

| #   | ACs                | What ships                                                                                      | Est. core lines |
| --- | ------------------ | ----------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-4, AC-7   | Walking skeleton: the package, a terrain-only region map, and a made-up path clearing the dark. | 400             |
| 2   | AC-2, AC-3, AC-6   | Journey rules: short quiet days, jumps, and refusing a bad journey.                             | 180             |
| 3   | AC-8               | All of Utah in a light street-map look, with a wider clearing and a statewide made-up journey.  | 400             |
| 4   | AC-5               | Icons for stops and landmarks that light up.                                                    | 220             |
| 5   | AC-9, AC-10, AC-11 | Replay controls, reduced motion and the frame counter.                                          | 260             |

## Open questions

Each has a default answer that applies if nobody answers.

- Which map library? → default: MapLibre GL JS, as in the agreed plan. The site is built with Vite.
- Where does the region's map data come from? → default: Overture Maps for the border, water, parks, roads, towns and landmarks. A script fetches them once, and the result is committed. The worldwide map can still use Protomaps and Mapterhorn.
- How large may the committed region data be? → default: 4 MB in total. The Moab height tiles (10 MB) are removed.
- How does the owner try it on a phone? → default: a private page, published by the agent after each slice that changes what you see. Public hosting comes with a later spec.

## Decisions

Product-owner decisions, dated.

- 2026-12-25: a public website, free, with everything processed on the visitor's device.
- 2026-12-25: the path replay is the main feature, takes about a minute, and clears a dark map.
- 2026-12-25: a flat map with original art. Icons mark stops as well as peaks, parks and famous sights.
- 2026-12-25: the region is Moab, Utah, about 100 km across. It covers Arches, Canyonlands, Dead Horse Point and the La Sal Mountains (longitude -110.3 to -109.1, latitude 38.1 to 39.0).
- 2026-12-25: spec approved, with the default answers to the open questions.
- 2026-12-25: build this prototype first, for one region, with made-up travel.
- 2026-12-26: Sam: "Let's do it just in Utah but lower detail. More google maps default view type." The region becomes the whole state, longitude -114.1 to -109.0, latitude 36.95 to 42.05. This replaces the Moab region and the contour-line look above.
- 2026-12-26: Sam confirmed that the dark cover the path clears stays.
- 2026-12-26: the all-Utah spec approved by Sam, with a 15 km clearing, after seeing sample pictures.
- 2026-12-26: Sam chose to ship slice 3 as two pull requests, to stay under the size cap: first this spec, the plan and the data script, then the map with its tests (AC-8 and AC-4's new distances).

## Dependencies

None. The agreed plan is a private document, so its decisions are copied above.

## Live procedure results

- AC-11: done 2026-12-26 (Sam's local date), after [PR 41](https://github.com/sam-bush-projects/travel-map/pull/41) merged. Pass.
  - Page: a private copy of the merged build with the counter always on, because the private link can't pass `?fps=1` to the page.
  - Phone and browser: an Android phone, model not given. Sam said Chrome; the screenshot shows the page open inside the Claude app.
  - Median frame rate: 60, at the end of the replay (goal: 30 or more).
  - "Does this feel like exploring?": Sam: "Yeah I think so, it would be fun if there was a japan version too", and "yeah it's pretty good". No changes to this map asked for. The Japan map is work of its own.
  - Seen in the screenshot: the name of Snow Canyon State Park is cut off at the left edge of a narrow screen. Left for the next change to the map page. Fixed 2026-12-27, after Sam asked for it: its name now sits above its icon.
