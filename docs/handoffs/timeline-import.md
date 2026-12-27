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

- `src/domain/travel.ts`: `inRegion()` and day counts. A day of travel is a date in the region's time zone with at least one point. `regions.ts` exports its list and plain names.
- `replay.ts`: cap any leg of `STAY_HOURS` or more. Today only stays and jumps are capped, so ten days outside Utah that end 20 km from where they began would take most of the replay.
- Three refusals. Each refused fixture holds a marker word, to prove that no message quotes it. After a refusal, restart the frame clock.

**Slice 3**

- Order: read, clean, keep the region, thin, make stops.
- Thinning is Douglas-Peucker with a stack. It never makes a leg over `JUMP_KM`, and it keeps the ends of stays.
- `overlay.ts`: going forward, add only the new legs to the mask.
- Check the `semanticType` values for home and work first.

**Slice 4**

- Same travel in both fixtures, with path times on whole minutes. Export steps in a `<dialog>`. Check the menu names against Google's help first. AC-12 gets a row in `docs/setup.md`.

**Answers to the plan's questions**

- A huge file before slice 3 loads, and replays slowly. Thinning stays in slice 3.
- One bad point skips its whole entry, and counts as one.

**Why slices with a size sign stay whole** (`docs/specs/README.md`, Size signs)

- Slice 1, wide context: it changes nine source files. The replay is built around one timeline that the map, icons and controls share, and AC-2 needs all of them to change journey together. The lost-graphics fix is here because AC-2's test loses the graphics after a file is chosen.
- Slice 3, three rules: one pipeline with one result, a real history that looks right.
- Slice 4, two intents: both are small, and AC-12 needs both.

**Open for slice 4:** AC-12 needs exact steps: how the private preview page is made, and how its frame counter is on, as a private link can't pass `?fps=1`.

## Slices

| #   | State       | Branch                         | PR  |
| --- | ----------- | ------------------------------ | --- |
| 1   | in review   | `claude/project-thread-relm0y` |     |
| 2   | not started |                                |     |
| 3   | not started |                                |     |
| 4   | not started |                                |     |

## Next session

Start line: `Build slice 2 of docs/specs/timeline-import.md`, in a new session from latest main, once slice 1 is merged.

Now: branch `claude/project-thread-relm0y`, uncommitted none once the slice 1 PR is open, last `pnpm check` passed, next action mark the slice 1 PR ready and queue it once every check is green (CI fix round 2 of 2 done).

Read: this file, the spec and `packages/web/AGENTS.md`.

Lessons:

- MapLibre keeps a loaded source's data, so a restored graphics context downloads nothing. A map file that failed to load is asked for again, whether or not a file was chosen.
- A phone may drop the graphics while its file picker is open. Then the map has no style, and adding a layer makes an empty one: leave the dark to `style.load`.
- CI runs `pnpm check` in a copy of the repo with no `.git` (`packages/harness/test/check.e2e.test.ts`). A test that needs git makes its own repo.
- `brightness()` can take over a second on a CI runner. To try a browser test on a slow machine, pin it to one busy core with `taskset`.
- Chrome logs a `willReadFrequently` warning that comes from `brightness()` in `test/page.ts`, not from the site.
- `src/import.ts` has one refusal message, and leaves the earlier replay running. Slice 2 splits it.
- The words beside the button take six lines at 360 px. Shorten them when slice 2 adds more.
