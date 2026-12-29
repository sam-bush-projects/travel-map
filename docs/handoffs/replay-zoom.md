---
spec: docs/specs/replay-zoom.md
---

# replay-zoom: handoff

## Plan

Slice 1 merged in #82. Slice 2 was planned and reviewed 2026-12-28 by the main session. No `planner` run: the source change is one line. Paths are under `packages/web/`.

- **Source:** `main.ts` loads the follower with the made-up journey's views as soon as the page's handle exists, before the first paint. It keeps the region's distances, which both made-up journeys reach anyway.
- **AC-6 test**, in `test/replay-zoom.e2e.test.ts`: Utah and Japan on a phone.
- **Older tests that expected the whole region.** The map now moves in every frame of the made-up replay, so:
  - `drawn()` in `test/page.ts` never sees `loaded()` between frames: each jump marks the map as changed. It should look right after a `render` event.
  - A test that moves the map while the replay plays first has to take hold of it, as a visitor does: a wheel event with no distance stops the following.
  - A test about the whole region, or that needs a still picture, takes hold and shows the region first.
- No assertion is weakened, and no timeout is raised.

## Slices

| #   | State       | Branch                         | PR  |
| --- | ----------- | ------------------------------ | --- |
| 1   | merged      | `claude/project-thread-rw3zn4` | #82 |
| 2   | in progress | `claude/project-thread-rw3zn4` |     |

## Next session

Start line: `Build slice 2 of docs/specs/replay-zoom.md`, in a new session from latest main.

Now: branch `claude/project-thread-rw3zn4`, built and all browser tests pass, next action: review, then open the PR.

Read: the spec and this plan.

Lessons: MapLibre keeps a name where it last fitted, so a test of a name's place has to place the names afresh after it moves the map.
