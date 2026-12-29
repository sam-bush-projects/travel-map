---
spec: docs/specs/replay-zoom.md
---

# replay-zoom: handoff

## Plan

Reviewed 2026-12-28 by the main session. Paths are under `packages/web/`. The owner tried and approved a throwaway prototype of this look.

**Tests**

- `test/replay-zoom.test.ts` (new): AC-1 in Utah and Japan, for each of 3,601 frames: the view holds every point reached and `positionAt()`, width and height never shrink, no edge moves more than about 1% of the final size in a frame, neither side is under 8 times the clearing distance, and second 60 holds everything. Travel is built with `pace()`: three spreading drives with a break of about 300 km. AC-1 again: 300,000 points in a few seconds. AC-2: 50, 5 and about 565 km in Utah give 2, 1 and 15 km; one Japan row is capped at 40.
- `test/replay-zoom.e2e.test.ts` (new): AC-3 at 360x640 Utah, 1280x720 Utah and 360x640 Japan; AC-4 for drag, wheel, keyboard and pinch, and for a file chosen after a drag; AC-5 with `reducedMotion`. In AC-3, statewide travel on a 360x640 phone is also wholly in view at the end.
- `test/timeline-import.e2e.test.ts` changes because the approved behaviour does. Its file spans about 44.5 km, so it clears about 1.8 km: `offLeg(10)` lit becomes `offLeg(1)`, `offLeg(30)` dark becomes `offLeg(4)`. `demoOnly` places are out of view, so pause and jump to the region first. AC-9's `around` samples closer to the line.

**Interfaces**

- `src/domain/camera.ts`: `fitted(distances, timeline): Distances`, `camera(timeline, clearKm): (second) => [[west, south], [east, north]]`. No DOM or MapLibre. One pass over the points makes running sums at 1,200 steps, each step's box taken at its end, so the 3-second average always holds the path. Both use the middle latitude, as `overlay.ts` does.
- `src/domain/rules.ts`: `VIEW_SECONDS` 3, `VIEW_TIMES` 8, `SPREAD_PART` 1/25, `LEAST_CLEAR_KM` 1, and the step count, margin and closest zoom (11, shared with the map options).
- `src/domain/geo.ts`: the inverse of `mercator()`.
- `src/controls.ts`: a `played` callback, called at the start of `play()`, before it starts over. Pausing never resumes following.
- `src/icons.ts`: `load(timeline, stops, distances)` remembers the distances, starting from the region's.
- `src/follow.ts` (new): holds the views and whether it follows. `movestart` with an `originalEvent` is the visitor's hand. Resuming calls `map.stop()`. It refits on `resize`. Bottom padding is the credits' measured height and a gap, top padding clears the link; each is at most a quarter of the map's height. Measure on load and on resize, never per frame. With reduced motion it always uses second 60. With no file it does nothing.
- `src/main.ts`: `swap()` gives the distances to the icons and `darken()`, then loads the follower, then the player. `style.load` uses the current distances. `pace()` keeps the region's own.
- No change to `import.ts`, `index.html`, `overlay.ts`, `pace.ts` or `style.ts`.

**Answers**

- Statewide travel needs a zoom under Utah's `minZoom` on a small phone: on a visitor's file, `follow.ts` lowers the map's minimum zoom to what the whole travel needs.
- Moving the slider doesn't resume following. Only play or a new file does.
- Seven source files change (wide context), most by a few lines. It stays one slice, as it is one behaviour.
- Landmarks: time a swap with a large file, and fix it only if it is slow.

## Slices

| #   | State       | Branch                         | PR  |
| --- | ----------- | ------------------------------ | --- |
| 1   | in progress | `claude/project-thread-rw3zn4` |     |

## Next session

Start line: `Build slice 1 of docs/specs/replay-zoom.md`, in a new session from latest main.

Now: branch `claude/project-thread-rw3zn4`. The spec and this plan go in a docs PR first, as the slice with them is over the size cap. The slice is built and its tests pass; next action: clean up, review and open its PR.

Read: the spec and this plan.

Lessons: none yet.
