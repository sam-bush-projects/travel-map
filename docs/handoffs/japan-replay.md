---
spec: docs/specs/japan-replay.md
---

# japan-replay: handoff

## Plan

Reviewed 2026-12-27 by the main session. Sam approved the spec after trying a private preview. The committed site gives the same look and trip. The preview's scripts are in the project's shared files, under `previews/japan-sample-source/`.

### Tests

All are inside `describe("japan-replay")`. In `reveal.test.ts` that is a second `describe`; the first stays untouched.

| AC   | Test file (in `packages/web/test/`) | What it asserts                                                                                                                                                                                                                                |
| ---- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | `japan.e2e.test.ts`                 | Like the site's AC-7 test: no errors, no 4xx, no outside requests, the path moves within 5 s. Hiding `ground` changes the picture. The first date is `Mar 19, 2025`: in Denver it would still be Mar 18.                                       |
| AC-1 | `japan.e2e.test.ts`                 | With reduced motion and names hidden, grid places are lit where `clearnessAt(timeline, 60, place, { clear: 33, edge: 75, landmark: 40 })` is 1 and dark where it is 0. So the shader has Japan's distances. The margins allow for scale error. |
| AC-2 | `reveal.test.ts`                    | Japan's distances: 35 km clear, 70 km dark. Utah's: 30 km dark. A landmark 39 km away lights with Japan's only.                                                                                                                                |
| AC-3 | `japan.test.ts`                     | The committed journey parses, has exactly one jump, from Tokyo to Kagoshima, and every point is inside the bounds.                                                                                                                             |
| AC-4 | `japan.e2e.test.ts`                 | Hiding each group changes the picture: `ground`, `state`, water, parks, roads, rail, towns. Credits show. Failing `water`, `rail` and `landmarks` in turn shows the message and the replay carries on. Only Japan's icons have `icon-size`.    |
| AC-5 | `japan.e2e.test.ts`                 | At 360 px and 1280 px, each region's link opens the other's replay, with no sideways scroll.                                                                                                                                                   |

### How the pages share code

- One `index.html` and one `main.ts`. `?region=japan` picks a region; no value or an unknown one means Utah.
- `domain/rules.ts`: the three distance constants become `type Distances = { clear; edge; landmark }`, `UTAH_KM` (15, 25, 15) and `JAPAN_KM` (40, 65, 40).
- `domain/regions.ts` (new, no DOM or MapLibre): a `Region` type, the table below and `regionFrom(search: string)`.
- `clearnessAt()` and `landmarkLitFrom()` take a last argument `distances = UTAH_KM`, so existing tests stay as they are. `clearness()`, `overlay()`, `iconLayer()` and `replayControls()` take theirs as required, so the compiler catches a gap.

| Field                | Utah                                         | Japan                                        |
| -------------------- | -------------------------------------------- | -------------------------------------------- |
| `id`, `title`        | `utah`, today's title                        | `japan`, `travel-map: a replay across Japan` |
| `folder`             | `data/` (files don't move)                   | `data/japan/`                                |
| `bounds`             | -114.1, 36.95, -109.0, 42.05                 | 128.6, 30.9, 146.0, 45.6                     |
| `padding`, `minZoom` | 24, 5                                        | 12, 3                                        |
| `timeZone`           | `America/Denver`                             | `Asia/Tokyo`                                 |
| `distances`          | `UTAH_KM`                                    | `JAPAN_KM`                                   |
| `files`              | state, parks, water, roads, towns, landmarks | slice 1: state; slice 2: all, plus rail      |

### Slice 1: a Japan page that replays

About 560 core lines: over the target, under the cap. It touches 8 source files, but each edit replaces a constant with a region value, and a half-wired page would show wrong distances.

1. Tests for AC-1, AC-2 and AC-3.
2. `rules.ts`, `regions.ts`, `reveal.ts`, `icons.ts` in `src/domain/`.
3. `fetch/japan.py`: laid out like `utah.py`, with the same release, non-empty checks, and the 50 km leg and 4 MB asserts. Writes `state` and `journey` to `public/data/japan/`. English names come from `names.common`, then `names.primary`. S3 gets `proxy_options` from `HTTPS_PROXY` when set.
4. The two data files, generated by the script.
5. `.prettierignore`: cover `packages/web/public/data/**/*.json`.
6. `src/style.ts`: `baseStyle(data, region)`. Japan has a sea background, a `ground` fill from `state`, and thin prefecture borders. Utah's layers don't change.
7. `src/overlay.ts`, `src/icons.ts`, `src/controls.ts`, `src/main.ts`: use the region. Landmarks load only when they are in `files`.
8. `packages/web/AGENTS.md`, `public/data/README.md`, this handoff.

### Slice 2: Japan's full look, and the links

About 320 core lines. The look and the links ship together, as the approved table says; the links are about 25 lines.

1. Tests for AC-4 and AC-5. `picture()` moves from `site.e2e.test.ts` to `page.ts` unchanged.
2. `fetch/japan.py`: water, parks, towns, roads (one line for a divided road), rail and landmarks. Slice 1's files must not change.
3. `regions.ts`: all files. `style.ts`: white trunk roads from zoom 6, yellow motorways, grey rail, town sizes for 60,000 to 3,000,000 people.
4. `src/icons.ts`: `icon-size` from 0.6 at zoom 3.8 to 1 at zoom 6, for Japan only. Utah on a small phone opens at about zoom 5.5, so it would change too.
5. One link, top right, at least 44 px tall, clear of the credits and the frame counter. The page links to `./?region=japan`; on Japan `main.ts` makes it `./`.
6. Docs: both `packages/web` files, the root `AGENTS.md` Status line, the spec index, this handoff.

### Answers to the plan's questions

- **Address:** `?region=japan` on the one page. No copied HTML.
- **Landmarks:** looked up by exact Overture name, nearest to a rough expected position, failing if none is within 10 km. The English label is in the table. The preview used typed coordinates.
- **Shared fetch code:** `japan.py` stands alone, so `utah.py` and its data don't change.
- **Overlay scale:** accepted and documented. One km scale for the whole map draws 40 km as about 43 km in Kagoshima and 37 km in Asahikawa.

### Risks

- **Utah's look:** no test compares it pixel by pixel. Before each PR, compare Utah's `JSON.stringify(baseStyle(…))` on `origin/main` and on the branch.
- **Cap:** if slice 1 passes 600 lines, stop and ask.
- **Security review:** both slices touch `packages/web/fetch/`, a sensitive path.
- **Credits:** slice 1's rows are all OpenStreetMap. English town names from `names.common` may come from Esri Community Maps (CC BY 4.0), which the page doesn't credit: slice 2 checks the `sources` of the names it keeps, and credits or avoids them.
- **Private preview:** it can't take `?region=japan`, so Japan stays a second private page.

## Slices

| #   | State       | Branch                         | PR  |
| --- | ----------- | ------------------------------ | --- |
| 1   | in review   | `claude/project-thread-8dh188` |     |
| 2   | not started |                                |     |

## Next session

Start line: `Build slice 2 of docs/specs/japan-replay.md`, in a new session from latest main.

Now: slice 1 is built and in review on `claude/project-thread-8dh188`, last `pnpm check` passed. Next action: once its PR is merged, write slice 2's tests.

Read: this file, the spec, `packages/web/fetch/japan.py` and `packages/web/src/domain/regions.ts`.

Lessons:

- Slice 1's data has no credit gap: all outlines and rail lines are OpenStreetMap. Esri Community Maps (CC BY 4.0) supplies some translated names in `divisions`, so check the town names' sources.
- `Region.sea` tells the styles apart: Japan's `ground` is a fill from `state`, over a sea background. Use the same field for other looks that only Japan has.
- `fetch/japan.py` reaches S3 through `HTTPS_PROXY` when it is set. A run takes about a minute.

From the deleted `replay-prototype` handoff (its spec is `implemented`; git history keeps the rest):

- Open: on a narrow screen, the name of Snow Canyon State Park is cut off at the left edge. Fix it with the next change to the map page.
- After this spec, the next one to write is `timeline-import`. The Scope section of `docs/specs/replay-prototype.md` lists what later specs cover.
- Add the overlay on `style.load`, never on `load`: MapLibre paints before `load`, and it drops custom layers when the graphics context is lost.
- `positionAt()`, `clearnessAt()` and the overlay must agree when points share a time. Change them together.
- A name hidden by opacity still takes room and pushes town names away. Leave the name empty instead.
- Tests hide symbol layers before they sample brightness, and serve their own `landmarks.json`, so no icon sits on a sample.
