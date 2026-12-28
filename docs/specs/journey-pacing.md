---
status: implemented # draft | approved | implemented | superseded
phase: product
packages: [web]
evidence-date: 2026-12-27
---

# journey-pacing: your own replay lingers on new places and skips routine days

## Problem

Sam replayed their own Timeline file and said: "lots of jumps really quickly doesn't feel like the heros journey and lots of days where nothing happens much." Every day gets an equal share of the 60 seconds, so in a history of years the commutes take the time and the trips flash by. In five made-up years, new ground appeared in only 9 of the 60 seconds.

## Scope

**In:**

- A new timing for journeys read from a visitor's file: time goes to new ground, not to days.
- Routine days left out of the replay, and a short rest at the end of each trip.
- Gaps that were probably drives, drawn as drives.

**Out:** (each item says where it goes instead)

- The made-up Utah and Japan journeys → they keep their timing.
- GPS errors, thinning and stay icons → slice 3 of [timeline-import](timeline-import.md).
- A map that moves in close and follows each trip, and names for trips → a later spec.
- Choosing dates → the saving and sharing spec.

## Behaviour

- The replay of a visitor's file still lasts 60 seconds, and still goes forward in time.
- **New ground** is ground the path has not been near before: no earlier part of the path is within two thirds of the region's clearing distance (10 km in Utah). The last stretch of path, two and a half times that distance (25 km in Utah, 67 km in Japan), doesn't count as earlier, so that a road is new while it is first driven.
- **Pace.** A kilometre of new ground takes the same time everywhere in the replay. A kilometre of known ground takes 15% of that.
- **Routine days** are not shown: days, counted from 4 am in the region's time zone, with less than 8 km of new ground. A day that is shown starts up to 15 km before its first new ground, and ends up to 15 km after its last.
- Between two shown parts the path stops and starts again elsewhere. Nothing is drawn or cleared between them.
- **A trip** ends where the next shown part begins more than 5 km away, or more than 36 hours later. The path rests there for 0.35 seconds. All rests together take at most a fifth of the replay.
- **Drives.** A gap of up to 150 km between two neighbouring points, at 25 to 170 km/h, is drawn as a straight drive and clears ground. For a visitor's file this replaces the 50 km jump rule of [replay-prototype](replay-prototype.md). Any other gap over 50 km is a break, as between two shown parts.
- When no day has enough new ground, every day is shown.
- An icon for a stay on a day that isn't shown lights up when the replay passes that date, and at the latest at the end.
- The page says how many trips it shows, and that routine days are skipped.
- The numbers above are constants in the domain's rules module.

## Acceptance criteria

- **AC-1:** Given five made-up years of commuting with a trip every three weeks, when the timeline is built, then new ground appears in at least 50 of the 60 seconds, and time never goes back. — `packages/web/test/journey-pacing.test.ts`
- **AC-2:** Given a drive over new ground and the same drive again a month later with a new road at its end, when the timeline is built, then a known kilometre takes 15% of the time of a new one, and only the last 15 km before the new road are shown again. — `packages/web/test/journey-pacing.test.ts`
- **AC-3:** Given a history of routine days alone, when the timeline is built, then every day is shown and the replay still lasts 60 seconds. — `packages/web/test/journey-pacing.test.ts`
- **AC-4:** Given the built site and a made-up file with two trips and routine days between them, when it is chosen, then the path moves along both trips, nothing is cleared between them, and the page says that it shows 2 trips and skips routine days. — `packages/web/test/journey-pacing.e2e.test.ts`
- **AC-5:** Given gaps of 120 km at 90 km/h, 120 km at 600 km/h and 300 km at 90 km/h, when the timeline is built, then the first is a drive that clears ground, and the other two are breaks. — `packages/web/test/journey-pacing.test.ts`
- **AC-6:** Given many trips, when the timeline is built, then each trip's end has a rest, and the rests together take at most 12 seconds. — `packages/web/test/journey-pacing.test.ts`
- **AC-7:** Given stays on shown days, on skipped days and after the last trip, when the replay ends, then every stay's icon is lit, and none was lit before its date was reached. — `packages/web/test/journey-pacing.test.ts`

## Slices

| #   | ACs                    | What ships                                                                                    | Est. core lines |
| --- | ---------------------- | --------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4 | Walking skeleton: a visitor's file replays at the pace of new ground, without routine days.   | 400             |
| 2   | AC-5, AC-6, AC-7       | The finer points: probable drives, a rest at the end of each trip, and icons on skipped days. | 220             |

## Open questions

None open.

## Decisions

Product-owner decisions, dated.

- 2026-12-27: Sam, on the first replay of their own file: "lots of jumps really quickly doesn't feel like the heros journey and lots of days where nothing happens much."
- 2026-12-27: Sam, after trying their file in a private preview with this pacing: "yeah much better".
- 2026-12-27: spec approved by Sam as written.
- 2026-12-27: Sam approved scaling the stretch that doesn't count as earlier with the region: it was 25 km everywhere, too short for Japan.

## Dependencies

- [timeline-import](timeline-import.md), slice 3: it cleans the points that this spec paces, so it merges first.
- [replay-prototype](replay-prototype.md): the replay and its controls.

## Live procedure results

None: this spec has no live procedure.
