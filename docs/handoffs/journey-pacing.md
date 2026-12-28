---
spec: docs/specs/journey-pacing.md
---

# journey-pacing: handoff

## Plan

Reviewed 2026-12-27 by the main session. Paths are under `packages/web/`. Unit tests: `test/journey-pacing.test.ts`. Browser test: `test/journey-pacing.e2e.test.ts` (AC-4). `timeline-import` slice 3 is merged.

**Timing**

- New module `src/domain/pace.ts`: `pace(journey, region)` returns the `Timeline` plus `trips` and `skipsRoutine`. It does no cleaning. Only `swap()` in `main.ts` calls it; the demos keep `buildTimeline()`.
- A break is an optional `cut` on a Timeline point: `jump` is false, and `at` equals the point before. Only `legsOf()` checks it. Clearing, landmarks, mask and trail all go through `legsOf()`, and arcs are drawn only for `jump`.
- Thinned legs can be almost 50 km, so work in steps of at most 2 km: each has its km, new or known, a day, and shown or not. Output the original points, plus points where a state changes.
- New ground: a grid of squares, `near / 5` wide, that remember the first place and path km seen there. Check the real distance. After a break, all earlier path is earlier.
- `near` is two thirds of the region's clearing distance: 10 km in Utah, 26.7 km in Japan.
- Days start at 4 am local time: read the local date and hour, as subtracting 4 hours is wrong when clocks change. Share the cached date work with `inRegion()`.
- With no ground covered at all, fall back to `buildTimeline()`.
- The last point, and every point that shares its second, is at exactly 60.

**Japan:** the last stretch of path that doesn't count as earlier is 2.5 times `near`: 25 km in Utah, 67 km in Japan. Sam approved this on 2026-12-27.

**Slice 1** (about 430 core lines; the rule sits in one module and half is tests)

1. Tests. AC-1: measure new ground by brute force on `positionAt()`, not with `pace.ts`. AC-2: also with 45 km legs, and in Japan. AC-3: a commute of about 2 km. Also 4 am across a clock change, and a journey of one point. AC-4: two trips with routine days at a place at least 60 km from both, and the map keeps half the height at 360 px.
2. `rules.ts`, `replay.ts` (`cut`, `legsOf()`), `travel.ts`, `pace.ts`, `main.ts`, `import.ts`, then `packages/web/AGENTS.md`.
3. The page says "Showing 2 trips, without routine days.", or "Showing every day." when none was skipped. The "N of M days" sentence stays.

Until slice 2: every gap over 50 km is a break, trips end without a rest, and a stay after the last shown point stays unlit.

**Slice 2** (about 210 core lines)

- A raw gap over 50 km is a break unless it is a drive. Both ends must survive thinning with their own times, or a stay's hours count as driving: test it through `travelIn()`.
- Each trip's end is repeated after its rest, and the cut that follows shares that second.
- `stopsBy` on the Timeline, set to 60 by `pace()`, so `stopLitFrom()` lights a late stay at the end. For the demos it still returns `Infinity`.
- Someone who leaves Utah and comes back within 150 km at driving speed gets a straight drive along the border. The spec allows it; say so in the PR.

**Why slices with a size sign stay whole** (`docs/specs/README.md`, Size signs)

- Slice 1, wide context: one new module holds the rule. The other five source files change by a few lines each. It is planned a little over the target, as half of it is tests.
- Slice 2, three rules: each is small, and together they finish one timing.

**From `timeline-import` slice 3:** `travelIn()` in `travel.ts` drops errors, keeps the region, makes stops and thins, in that order. Thinning keeps the ends of jumps over 50 km and of stays of 3 hours, and makes no leg of 24 hours. `overlay.ts` adds to the clearing mask going forward and needs seconds that never fall. `journey.stops` has one stop per place, at its first long visit.

**Prototype:** the owner's tried version is in the project files, not in this repo. Use its rules, not its shape.

## Slices

| #   | State     | Branch                         | PR  |
| --- | --------- | ------------------------------ | --- |
| 1   | merged    | `claude/project-thread-relm0y` | #74 |
| 2   | in review | `claude/project-thread-relm0y` |     |

## Next session

Start line: `Mark docs/specs/journey-pacing.md as implemented`, in a new session from latest main, once slice 2 is merged.

Now: branch `claude/project-thread-relm0y`, uncommitted none once the slice 2 PR is open, last `pnpm check` passed, next action queue the slice 2 PR once every check is green.

Read: this file, the spec and `packages/web/AGENTS.md`.

Lessons:

- Out and back within 25 km of path counts as new both ways, as the spec says. So in tests a routine day needs less than 8 km in all, the way back and the night's gap included.
- `cut` is on the point after a break, at the same second as the point before. A rest adds to the second of the point before it.
- A lone point between two breaks has no leg, so it is not in the replay.
- A rest repeats a point at a later second, so its two ends share a time. `along()` must give that time exactly, or the date goes back by a hair.
