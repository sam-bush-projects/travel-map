---
spec: docs/specs/timeline-import.md
---

# timeline-import: handoff

## Plan

Reviewed 2026-12-27 by the main session. Paths are under `packages/web/`. Unit tests: `test/timeline-import.test.ts`. Browser tests: `test/timeline-import.e2e.test.ts` (AC-2, AC-6, AC-11). AC-12 is live.

**File formats** (undocumented by Google; checked against public readers)

- Android: an object with `semanticSegments[]`. Each has `startTime`, `endTime` (ISO 8601 with an offset) and one of: `timelinePath[]` of `{point: "38.5733°, -109.5498°", time}`; `visit {hierarchyLevel, topCandidate: {semanticType, placeLocation: {latLng}}}`; `activity {start: {latLng}, end: {latLng}}`; `timelineMemory` (ignored). `rawSignals` and `userLocationProfile` are ignored.
- iPhone: a bare array of the same entries. Places are `"geo:38.5733,-109.5498"` strings with no `latLng` object, numbers are strings, and path points have `durationMinutesOffsetFromStartTime` in place of `time`.
- Older Takeout: a root `locations` or `timelineObjects`.

**Slice 1**

1. Tests and made-up fixtures in `test/fixtures/timeline/`, never under the export's real names. `vitest.config.ts` gets 30 s timeouts, as the unit tests start git.
2. `.gitignore`: `Timeline*.json` and `location-history*.json`, which covers copies such as `Timeline (1).json`.
3. `src/domain/timeline-file.ts`: `readTimeline(text)` returns `{ journey, skipped }`. A visit gives a point at its start and end, a trip its two ends. Stable sort by time. No stops until slice 3. Uses `place()`, exported from `journey.ts`. Fixed messages: a `JSON.parse` error quotes the file, so never show, log or chain it.
4. Huge files load without crashing: no `Math.min(...array)` over points in `overlay.ts`, no quadratic `includes` in `share()`, a binary search in `positionAt()`.
5. Swapping journeys: `main.ts` holds the current timeline and stops. In one task: `icons.load()`, replace the `overlay` layer (placed before `icons`, with `onRemove` freeing its GPU objects), then the controls' `load()`. `style.load` builds from the current journey too.
6. Existing bug to fix there: after a lost graphics context the rebuilt style may already have the `icons` source, so `icons.add()` would throw.
7. `src/import.ts` and a row in `index.html` between the map and `#controls`: a status text ("This journey is made up.") and a 48 px "Use my Timeline" button. It is enabled only after the map's `load` and once the landmarks have settled, so that no request is in flight after a choice.
8. Parse on the main thread after a painted "Reading your file…". No Worker file or dynamic `import()`: each is a request.
9. On `pageshow` with `persisted`, reload, so the Back button can't bring the travel back.

**Slice 2**

Detail added 2026-12-27 by the main session, before the tests.

- `src/domain/regions.ts`: a `name` on each region ("Utah", "Japan"), and an exported `REGIONS` list.
- `src/domain/travel.ts`: `inRegion(journey, region)` returns `{ journey, days, allDays }`: only the points inside `region.bounds`, the days with a point inside, and the days with any point. A day of travel is a date in the region's time zone with at least one point. The journey may have no points. Format a date only when the time leaves the quarter hour of the point before: 300,000 calls to `Intl` are slow.
- `replay.ts`: cap any leg of `STAY_HOURS` or more. Today only stays and jumps are capped, so ten days outside Utah that end 20 km from where they began would take most of the replay.
- `timeline-file.ts`: `readTimeline()` keeps its signature and throws one of three fixed messages, each saying why and what to do: not JSON; an older Takeout file (a root `locations` or `timelineObjects`); no travel that can be read (anything else, an iPhone file included until slice 4).
- `import.ts`: shows the message, then whose travel is on the map. After a good read: "Your travel: 12 of 340 days are on this map.", then the skipped count. With no day in this region, the page says so and names each other region that has travel, or says there is none on either map. The words that stay beside the button get shorter.
- After a file that isn't replayed, the frame clock restarts, so the time spent reading isn't added to the replay.
- Slice 1's two follow-ups: a failure while swapping journeys goes to `show()` with the fixed WebGL words, never to the file's message; the overlay's `onRemove`, `prerender` and `render` do nothing when its setup never finished; once `show()` has run, the button stays off, also when a file was being read.
- AC-4 tests: `inRegion()` on a file with travel in Utah, in Japan and elsewhere; a day with points inside and outside counts once in each; days follow the region's time zone; a 10-day gap that ends 20 km away takes at most `STAY_SECONDS`.
- AC-5 tests: each refused text holds a marker word that no message contains.
- AC-6 tests, at 360 and 1280 px wide: each refusal, travel only in the other region (from both pages), travel in neither, and a partly inside file. The earlier replay is still playing, reading adds no leap (slow `JSON.parse` down in the page), the page never scrolls sideways, and at 360 by 640 px the map keeps at least half the height. A swap whose drawing fails shows the alert, doesn't blame the file and leaves the button off.

**Slice 3**

Detail added 2026-12-28 by the main session, before the tests.

- Order in `travelIn()` (`travel.ts`), after `import.ts` has read the file: drop GPS errors, keep the region, make stops, thin. Errors go first, so that one far away adds no day. Stops go before thinning, because thinning keeps their points.
- `rules.ts`: `ERROR_KMH` 1,000, `ERROR_KM` 50, `THIN_KM` 0.5, `STOP_HOURS` 3, `STOP_KM` 1.
- `readTimeline()` now puts every top-level visit in `journey.stops`, short ones too, labelled "Home", "Work" or "". `semanticType` has no official list of values: public readers show `HOME`, `WORK`, `INFERRED_HOME`, `TYPE_HOME` and "Home". So take the last word, in any case: `home` or `work`.
- `inRegion()` keeps only the stops inside the bounds, as it does the points.
- New `src/domain/cleaning.ts`, three functions, each from a journey to a journey:
  - `withoutErrors()`: one pass, comparing each point with the last point kept and the next one, so that errors that alternate with good points don't take the good ones with them. The first and last points stay. Two points at one place and one time are no speed at all. Distances are great-circle (a new `kmBetween()` in `geo.ts`): `kmToLeg()` is only good for tens of km, and wrong across the date line.
  - `withPlaces()`: stops become one per place, from visits of `STOP_HOURS` or more. A visit within `STOP_KM` of a place found earlier joins it. The place keeps its first visit's position and times, and the first label that any of its long visits has.
  - `thinned()`: Douglas-Peucker with a stack, measured with `kmToLeg()`. It always keeps the first and last point, both ends of a jump, both ends of each stay (`STOP_HOURS` within `STAY_KM`), the points at a stop's start and end, and every 1,000th point (so that the work can't grow with the square of the length). A piece that is close enough but over `JUMP_KM` long, or `STAY_HOURS` or more in time, is split at its middle: the replay would make it a jump or shorten it.
- `overlay.ts`: when the second goes forward, add to the mask only the legs that end after the last masked second and start by now, and don't clear it. Going back, clear it and draw from the start. WebGL 2 has no first instance, so move the attribute pointers' offset. The trail is still drawn whole.
- AC-7 tests: one error far away is dropped; a real flight there and back stays, each way; errors that alternate with good points; an error at a place more than 50 km from only one side stays (it is a journey); a flight across the date line with one point at the far end stays.
- AC-8 tests: ten years of made-up daily travel (about 50 points a day, on a winding road, with nights at home), checked against every dropped point; no new jump; no new leg of `STAY_HOURS` or more on a straight road of hourly points; ends of a 5-hour stay on a straight road are kept; 300,000 points thinned in a few seconds. Compare dropped points only with the leg that spans them in time, so that the test stays quick.
- AC-9 tests: the criterion's own case, through `readTimeline()`; each `semanticType` spelling; a stop outside the region is left out; a home visit joining an unlabelled place names it.
- Browser tests, named after their criteria: a file with an error, a long visit and a home visit shows "Home" and no path at the error (AC-9). A guard on existing behaviour, allowed to pass at once: the clearing after many small steps forward looks the same as after one seek to the same second, and going back brings the dark back (AC-8).

**Slice 4**

Detail added 2026-12-28 by the main session, before the tests.

- `timeline-file.ts`: the entries are the root itself when it is an array, else `semanticSegments`. A place is a string, or an object with a `latLng` string; the text may start with `geo:`. A path point without a `time` is `startTime` plus `durationMinutesOffsetFromStartTime` minutes, a string or a number; anything else there (none, empty, null) makes the entry unreadable. The rest already copes: `hierarchyLevel` goes through `Number()`, and the sort copes with an iPhone file's paths, which all come after its visits and trips.
- The advice in the refusals names both files: `Timeline.json` from an Android phone, `location-history.json` from an iPhone. Keep it short: at 360 by 640 px the map keeps at least half the height (AC-6). An empty array is "no travel".
- Fixture `iphone.json`: the same travel as `android.json`, written as an iPhone does: a bare array, visits and trips first and paths last, path entries in UTC, numbers as strings, `placeID`, and the same one unreadable entry. No two entries may give different places at one time, as their order would then decide the journey.
- AC-10 tests: both fixtures give equal journeys and skipped counts; the offsets' odd cases; an iPhone file's nested visit is left out and its "Home" is named. In AC-5's test, an iPhone file is no longer refused.
- `index.html`: a second button in the `#import` row, "How to get the file", opens a `<dialog>`. It works at once, also before the map has loaded or when it can't be drawn, so its few lines in `main.ts` come before anything is awaited. Close it with a plain button and `close()`, not `<form method="dialog">`: a sandboxed page, such as the private preview, blocks forms. The dialog scrolls inside a short screen, and its buttons are at least 44 px high.
- The steps, checked 2026-12-28. iPhone: [Google's help](https://support.google.com/maps/answer/6258979?co=GENIE.Platform%3DiOS) says profile picture, Settings, Personal content, Export Timeline data, Save to Files; [newer](https://thereiwent.com/guides/export-google-maps-timeline/) [guides](https://timeline.place/guides/export-google-maps-timeline) call the third one Location & Privacy, so the page gives both names. Android, from the same two guides, as Google's help has no steps: the phone's Settings app, Location, Location services, Timeline, Export Timeline data, Continue, Save. On some phones Timeline is right under Location, and searching Settings for "Timeline" finds it.
- AC-11 tests, at 360 by 640 and 1280 px: the button opens the dialog; both lists and both file names are there, with the promise that the file stays on the device; nothing scrolls sideways; Close and Escape close it; the map still has half the height; opening it makes no request.
- AC-12: a row and the exact steps in `docs/setup.md`, with how the preview page is made.

**Answers to the plan's questions**

- A huge file before slice 3 loads, and replays slowly. Thinning stays in slice 3.
- One bad point skips its whole entry, and counts as one.

**Why slices with a size sign stay whole** (`docs/specs/README.md`, Size signs)

- Slice 1, wide context: it changes nine source files. The replay is built around one timeline that the map, icons and controls share, and AC-2 needs all of them to change journey together. The lost-graphics fix is here because AC-2's test loses the graphics after a file is chosen.
- Slice 2, over the size target: more than half of its lines are tests. It is one concern, what the page says about a file it can't fully replay, and that is why it is wide too: the reader, the region, the clock and the words all have a part in it. Slice 1's follow-ups are here because they decide whether a failure is blamed on the file.
- Slice 3, three rules, and over the size target: one pipeline with one result, a real history that looks right. More than half of its lines are tests. The mask change is here because a long history is what makes redrawing it every frame slow. It is wide, with eight source files: the visits come from the reader, the cut from the region, and the cleaning from its own file, each with a few lines.
- Slice 4, two intents: both are small, and AC-12 needs both.

## Slices

| #   | State  | Branch                         | PR  |
| --- | ------ | ------------------------------ | --- |
| 1   | merged | `claude/project-thread-relm0y` | #69 |
| 2   | merged | `claude/project-thread-yubqcl` | #70 |
| 3   | merged | `claude/project-thread-ie9mv5` | #71 |
| 4   | merged | `claude/project-thread-d9pr8m` | #73 |

## Next session

Start line: `Record the AC-12 result of docs/specs/timeline-import.md`, in a new session from latest main, once slice 4 is merged and the owner has given the three answers (`docs/setup.md`, "Your Timeline on your phone").

Now: branch `claude/project-thread-d9pr8m`, uncommitted none once the empty-export PR is open, last `pnpm check` passed, next action queue that PR once every check is green.

Read: this file, the spec and `packages/web/AGENTS.md`.

Lessons:

- MapLibre keeps a loaded source's data, so a restored graphics context downloads nothing. A map file that failed to load is asked for again, whether or not a file was chosen.
- A phone may drop the graphics while its file picker is open. Then the map has no style, and adding a layer makes an empty one: leave the dark to `style.load`.
- CI runs `pnpm check` in a copy of the repo with no `.git` (`packages/harness/test/check.e2e.test.ts`). A test that needs git makes its own repo.
- `brightness()` can take over a second on a CI runner. To try a browser test on a slow machine, pin it to one busy core with `taskset`.
- Chrome logs a `willReadFrequently` warning that comes from `brightness()` in `test/page.ts`, not from the site.
- After the page is held up, Chrome may stamp the next frame with a time from before the work ended. `restartClock()` in `controls.ts` allows for it.
- MapLibre keeps a custom layer whose `onAdd` threw, and goes on calling it.
- With no travel in this region, `import.ts` works out the whole day count again for each other region, only to see whether it is above 0.
- The clearing mask keeps the highest value of each pixel, and is only added to going forward. A part-drawn leg must therefore round as the whole leg does: the shader draws every leg with its whole quad and segment.
- Unnamed stops show an icon with no words. Only "Home" and "Work" have a name, whatever the spelling in `semanticType`. AC-12 is the first look at a real file's spelling.
- `test/made-up-timeline.ts` builds Android files only. The iPhone twin is a fixture, `iphone.json`: change it with `android.json`.
- 2026-12-28: the owner's own export, read by slice 2's build or an earlier one, replayed their travel. Which menu had the export, and the frame rate, are still open, and so is the cleaning from slice 3.
- The machine's own Node may be older than `.nvmrc`. Put the right one first on `PATH` before starting any agent.
- 2026-12-28, the owner's first try of AC-12, on an iPhone: the export was an empty list, as that phone had no Timeline saved, and the page's small words about it were missed. An empty export now has its own words, and every refusal is in a filled box. AC-12 is still open.
