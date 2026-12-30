---
status: implemented # draft | approved | implemented | superseded
phase: product
packages: [web]
evidence-date: 2026-12-30
---

# worldwide-map: replay travel from anywhere in the world

## Problem

The site is public, but it can only replay travel in Utah and Japan. Anyone who has been elsewhere sees part of their travel, or none. A visitor should be able to choose their file and watch all of it, wherever it was.

## Scope

**In:**

- One map of the whole world: coasts, countries, states, lakes, rivers, main roads, built-up areas and cities.
- All the travel in a visitor's file, on that map, with nothing about it sent anywhere.
- A view that goes to each part of the world in turn, then shows everything.
- Dates as they were where the visitor was, and travel on both sides of the Pacific shown together.
- The world map as the front page, with a made-up journey. Utah and Japan keep their more detailed maps, one tap away.

**Out:** (each item says where it goes instead)

- Smaller roads, parks and landmarks in close views of the world → a later spec. They need map pieces fetched by place, so it would have to ask the visitor first.
- Hills and relief → a later spec.
- Saving, choosing dates, sharing a picture, hiding home → the saving and sharing spec.

## Behaviour

- **One file for everyone.** The whole world map is one file on our own site, at most 10 MB. The page downloads all of it before a file can be chosen, and says so while it does. Every visitor downloads the same file, so the host learns nothing about where anyone has been. The privacy page's airplane-mode check still works.
- **How close.** The map can be zoomed as close as now (zoom 11). Its detail is made for zoom 6, so close views are plain: main roads and cities, and lines that can be a kilometre or so out of place.
- **All the travel.** No travel is left out for being outside a region, so the page only counts days: "Your travel: 412 days."
- **Areas.** Travel is split into areas: a gap in the path of more than 300 km starts a new one. In each area the view starts close and widens as the travel spreads, as in [replay-zoom](replay-zoom.md). It then moves to the next area in about a second. The last 3 seconds show all the travel. An area that would be on screen for less than 3 seconds shares a wider view with the next one, so a frequent flyer's replay doesn't jump about.
- **Clearing.** The clearing distance is 1/25 of the longer side of the largest area, from 1 to 40 km. It is right at every latitude. On screen it is never less than 10 pixels to each side, so that the end, with the whole world in view, still shows where the visitor has been. Its edge is smooth at every zoom.
- **Dates.** The date shown is the local date written in the file, not one time zone's. An iPhone writes its paths in UTC, so they take the offset of the nearest visit or trip.
- **The Pacific.** The map is cut where the visitor's travel leaves the widest gap, so travel in Japan and in California can sit side by side across the Pacific.
- **If the map can't be loaded,** the page says so, as now, and no file can be chosen.
- With reduced motion asked for, the view fits all the travel and does not move, as now.
- Borders are drawn as Natural Earth draws them: who controls the land in practice.
- Until the last slice, the world map is only at `?region=world`, with no link to it.

## Acceptance criteria

- **AC-1:** Given the built site, when the world map opens, then it draws from one map file of at most 10 MB, every request goes to the site's own host, and the file button is off until the whole file has arrived. — `packages/web/test/worldwide-map.e2e.test.ts`
- **AC-2:** Given a made-up file with travel on four continents, when a visitor chooses it, then all of it replays, the page counts its days, and the page makes no network request after the choice, also when the map is then moved and zoomed. — `packages/web/test/worldwide-map.e2e.test.ts`
- **AC-3:** Given a map file that is missing or cut short, when the world map opens, then the page says the map can't be loaded and the file button stays off. — `packages/web/test/worldwide-map.e2e.test.ts`
- **AC-4:** Given long stretches of travel in Europe, then Japan, then Australia, when the view is worked out for each frame, then it holds the path's current area, never shows more than one area except while moving between them, and holds all the travel for the last 3 seconds. — `packages/web/test/worldwide-map.test.ts`
- **AC-5:** Given 60 short trips on different continents, when the view is worked out, then no view is held for less than 3 seconds. — `packages/web/test/worldwide-map.test.ts`
- **AC-6:** Given travel on two continents whose largest area is 500 km long, when its clearing distance is worked out, then it is 20 km, and with a largest area of 3,000 km it is 40 km. — `packages/web/test/worldwide-map.test.ts`
- **AC-7:** Given the built site with travel at the equator and at 65° north, when each is viewed close, then the clearing at both reaches the same distance, to within 5%, and its edge has no steps. — `packages/web/test/worldwide-map.e2e.test.ts`
- **AC-8:** Given the built site at 360 px and 1280 px wide and travel on four continents, when the replay ends, then all of the travel is in view, clear of the credits, and the clearing is at least 10 pixels to each side of the path. — `packages/web/test/worldwide-map.e2e.test.ts`
- **AC-9:** Given travel in Japan and in California on the same day in UTC, when it replays, then each date shown is the local one written in the file, and a time with no offset uses UTC. — `packages/web/test/worldwide-map.test.ts`
- **AC-10:** Given travel in Japan and California only, when the view for the end is worked out, then it spans the Pacific and not the Atlantic, and a drive that crosses the date line in Fiji is one unbroken path. — `packages/web/test/worldwide-map.test.ts`
- **AC-11:** Given the built site at 360 px and 1280 px wide, when a visitor opens the site's address, then the world map plays a made-up journey, links lead to Utah and Japan, and no page says that only Utah and Japan can be shown. — `packages/web/test/worldwide-map.e2e.test.ts`
- **AC-12:** Given the built site with JavaScript off, when a visitor opens the privacy page, then it also credits Natural Earth and says that every visitor downloads the same world map. — `packages/web/test/worldwide-map.e2e.test.ts`
- **AC-13 (live procedure):** Given the public site and the owner's own phone, when the owner opens the front page with `?fps=1`, turns on airplane mode and chooses their file, then all their travel replays and the counter reads a median of 30 or more. The owner reports only these answers, and never sends the file. — results recorded below after merge.

## Slices

| #   | ACs                 | What ships                                                                                                       | Est. core lines |
| --- | ------------------- | ---------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3    | Walking skeleton: the world map from one file, and a visitor's whole file on it, at an address nothing links to. | 390             |
| 2   | AC-7, AC-8          | A clearing that is smooth and the right size at every zoom and latitude, and an end that fits a phone.           | 330             |
| 3   | AC-4, AC-5, AC-6    | The view goes to each area in turn, then shows everything.                                                       | 360             |
| 4   | AC-9                | Local dates.                                                                                                     | 300             |
| 5   | AC-10               | Travel across the Pacific, side by side.                                                                         | 350             |
| 6   | AC-11, AC-12, AC-13 | The world map becomes the front page, with its made-up journey and the words that change.                        | 330             |

## Open questions

Each has a default answer that applies if nobody answers.

- **How much detail does the world map have, given what fetching it tells the host?** → default: A.

  | Option                                                            | Basis          | Evidence                                                                                                                                                                                                                                             | Source                                                                                       |
  | ----------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
  | **A. A plain map, the same file for everyone (recommended)**      | data, judgment | Keeps the approved promise that choosing a file causes no request. A trial file was 6.7 MB, under Cloudflare's 25 MiB limit for a free static file. Close views are plain.                                                                           | `docs/specs/timeline-import.md`, https://developers.cloudflare.com/workers/platform/limits/  |
  | B. A street-level map, fetched in pieces for the places on screen | practice       | Looks like the Utah map, or better, everywhere. The host would see which places each visitor's map shows, so the privacy page would have to change and the airplane-mode check would fail. About 120 GB of storage, about $2 a month at 2027 prices. | https://docs.protomaps.com/basemaps/downloads, https://developers.cloudflare.com/r2/pricing/ |

- **What does the view do when travel is on several continents?** → default: A.

  | Option                                                            | Basis          | Evidence                                                                                                                          | Source                              |
  | ----------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
  | **A. Go close to each area in turn, then show all (recommended)** | data, judgment | Today's view only gets wider, so after the first long flight every later trip would be a few pixels long. More to build: slice 3. | `packages/web/src/domain/camera.ts` |
  | B. Keep today's rule: only ever wider                             | judgment       | Nothing to build, and the calmest to watch, but only the first area is ever seen close.                                           |                                     |

## Decisions

Product-owner decisions, dated.

- 2026-12-25: everything is processed on the visitor's device, with no upload and no accounts (from `replay-prototype`).
- 2026-12-30: Sam asked for the worldwide map as the next piece, after the site was published.
- 2026-12-30: spec approved by Sam as written, with the default answers to the open questions: a plain map that is the same file for everyone, and a view that goes close to each area in turn.
- 2026-12-30 (the building session, by the slice rules): slice 4 split into two, local dates and the Pacific, because with its tests it was over the 600-line cap. The criteria are unchanged.
- 2026-12-30 (the building session, not Sam): the Dates bullet now also says what slice 4 does with an iPhone's paths. The criteria are unchanged.

## Dependencies

- [public-launch](public-launch.md): its slice 2, the export guide, changes the same page and says that only Utah and Japan can be shown. Slice 6 here replaces that sentence and its AC-6.
- [replay-zoom](replay-zoom.md), [journey-pacing](journey-pacing.md) and [timeline-import](timeline-import.md): the view, the timing and the reading of the file.
- Map data: [Natural Earth](https://github.com/nvkelso/natural-earth-vector/blob/master/LICENSE.md), which is in the public domain. A script packs it once by hand, and the result is committed.
- One new library in the site, `pmtiles`, to read the packed file. It is under the BSD licence.
- No human setup and no cost.

## Live procedure results

- **AC-13:** done 2026-12-30 (Sam's local date), after [PR 116](https://github.com/sam-bush-projects/travel-map/pull/116) was published. Pass.
  - Sam was asked to open the live front page with `?fps=1` on their phone, turn on airplane mode, choose their file, and say whether all their travel replays and what the counter reads. Sam: "yes it replays and counter says 60" (goal: 30 or more).
  - Before it, in Chrome with a phone-sized window, offline, a made-up file replayed on the live front page. No request left after the file was chosen.
- **Dates abroad** (not a criterion): right in the owner's own file. Sam, 2026-12-30: "dates are okay too".
