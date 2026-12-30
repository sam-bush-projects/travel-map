---
status: implemented # draft | approved | implemented | superseded
phase: product
packages: [web]
evidence-date: 2026-12-28
---

# replay-zoom: your own replay starts close and zooms out as your travel spreads

## Problem

Sam replayed their own Timeline file and said: "it was such a small location it looks like very little movement on the map. I'd like it to be zoomed in and zoom out as the area expands." The map always shows the whole region, so travel in one part of it is a few pixels long. The path clears 15 km to each side in Utah, so zooming in alone would show a screen that is already clear.

## Scope

**In:**

- A view that follows a visitor's own travel: close at the start, wider as the travel spreads.
- A clearing distance that fits how far the travel spreads.
- The same view for the made-up Utah and Japan journeys (slice 2).

**Out:** (each item says where it goes instead)

- Zooming back in for each trip → a later spec.
- Smaller roads for close views → the worldwide map spec.

## Behaviour

- This applies to journeys read from a visitor's file, and to the made-up journeys. A made-up journey keeps its region's clearing distance, and its view is close from the first paint.
- **View.** At each replay second the view fits all the path so far, and a little of what comes next. It eases over 3 seconds, and only ever gets wider. At the end it fits all the travel shown.
- **Closest view.** The view is never closer than the map's closest zoom, nor narrower than 8 times the clearing distance.
- **Clearing.** The clearing distance is 1/25 of the longer side of the travel's area: at least 1 km, and at most the region's own distance. The fade's edge and the distance at which a landmark lights keep their proportion to it. It stays the same for the whole replay. Pacing still uses the region's own distance.
- **Slider.** The view depends only on the replay second, so moving the slider back zooms back in.
- **By hand.** When a visitor drags or zooms the map, it stops following. Pressing play, or choosing a file, makes it follow again.
- **Less motion.** With reduced motion asked for, the view fits all the travel from the start and does not move.
- When the window changes size, the view fits again.
- The numbers above are constants in the domain's rules module.

## Acceptance criteria

- **AC-1:** Given made-up travel that spreads out, with a break in it, when the view is worked out for each frame of the replay, then it always contains the path so far, never gets narrower, and never jumps. — `packages/web/test/replay-zoom.test.ts`
- **AC-2:** Given travel over 50 km, over 5 km and over all of Utah, when its clearing distance is worked out, then it is 2 km, 1 km and 15 km, and the edge and landmark distances keep their proportion. — `packages/web/test/replay-zoom.test.ts`
- **AC-3:** Given the built site and a made-up file with 50 km of travel, when it is chosen, then the map starts closer than the whole region and dark at its edges, ends wider with all the path in view and clear of the credits, and is close again when the slider goes back. — `packages/web/test/replay-zoom.e2e.test.ts`
- **AC-4:** Given a visitor's replay that is playing, when the visitor drags the map, then the view stays where they put it, and pressing play makes it follow again. — `packages/web/test/replay-zoom.e2e.test.ts`
- **AC-5:** Given a visitor who asks for less motion, when they choose a file and move the slider, then the view fits all the travel and does not move. — `packages/web/test/replay-zoom.e2e.test.ts`
- **AC-6:** Given the built site at Utah and at Japan, when the page opens, then the made-up journey starts closer than the whole region, zooms out as it plays, and ends with all its path in view and clear of the credits. — `packages/web/test/replay-zoom.e2e.test.ts`

## Slices

| #   | ACs                          | What ships                                                                                               | Est. core lines |
| --- | ---------------------------- | -------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: a visitor's replay starts close, zooms out as the travel spreads, and yields to touch. | 380             |
| 2   | AC-6                         | The made-up Utah and Japan journeys zoom out too.                                                        | 150             |

## Open questions

None open.

## Decisions

Product-owner decisions, dated.

- 2026-12-28: Sam, on the replay of their own file: "I'd like it to be zoomed in and zoom out as the area expands."
- 2026-12-28: spec approved by Sam as written, after a private preview of this zoom.
- 2026-12-28: Sam, after trying the finished zoom: "Looks good except for on the example one it doesn't do it". So the made-up journeys zoom too: slice 2 and AC-6.

## Dependencies

- [journey-pacing](journey-pacing.md): the timing of a visitor's file.
- [timeline-import](timeline-import.md): reading the file.

## Live procedure results

None: this spec has no live procedure.
