---
status: implemented # draft | approved | implemented | superseded
phase: product
packages: [web]
evidence-date: 2026-12-27
---

# timeline-import: replay your own Google Timeline file

## Problem

The site replays two made-up journeys. Nobody can see their own travel on it, which is what the product is for. A visitor should be able to pick the Timeline file their phone exports and watch it replay, with the file never leaving their device.

## Scope

**In:**

- A button on each region's page to choose a Timeline file, read inside the browser.
- The files that Google Maps exports from Android phones today, then those from iPhones.
- The part of the travel that is inside the region on screen, Utah or Japan, and a plain message about the rest.
- Cleaning: GPS errors dropped, and long histories thinned so that a phone can replay them.
- Icons for the places stayed at, and short export steps.
- Made-up sample files for the tests. Git ignores files with the export's usual names, so a real one is hard to commit by mistake.

**Out:** (each item says where it goes instead)

- Maps of anywhere else → the worldwide map spec.
- Keeping the file's travel after the page closes, erasing it, choosing dates, sharing a picture, hiding home → the saving and sharing spec.
- Names for stops, from the map or typed in → a later spec. The export has place IDs, not names, and asking Google would send stops off the device.
- Older Google Takeout files → a later spec. The page recognises them and says so.
- Public hosting, the full export guide and the privacy page → the launch spec.

## Behaviour

- The page opens with the made-up journey, as now, labelled as made up. A button, "Use my Timeline", opens the device's file picker.
- After a file is chosen, the page says it is reading it. Then the replay restarts with the visitor's own travel, and every rule of [replay-prototype](replay-prototype.md) and [japan-replay](japan-replay.md) applies.
- **Privacy.** From the moment a file is chosen, the page makes no network request because of it. Nothing from the file is stored, logged or put in the page's address. Error messages never quote the file. Reloading the page, or opening the other region, forgets the travel, and the panel says so.
- **What is read.** Paths, visits and trips (`timelinePath`, `visit`, `activity`), merged in time order. Raw GPS signals, Wi-Fi scans and the profile section are ignored. A visit inside another visit is ignored. An entry that can't be read is skipped and counted.
- **The region.** Points outside the region on screen are left out, and time spent outside is shortened like any other gap. The page says how many days of travel are on this map, out of how many in the file. When none are, the made-up journey stays, and the page names the other region if the file has travel there.
- **Cleaning.** A point is a GPS error when reaching it and leaving it would both take more than 1,000 km/h, and the points on either side are within 50 km of each other. Then points are thinned: a point is dropped only if the drawn path stays within 0.5 km of it.
- **Stops.** A place gets an icon when one visit there lasted 3 hours or more. Places within 1 km of each other share one icon. The icon says "Home" or "Work" when the file does, and otherwise has no name.
- **A file that can't be used** is refused with a message that says why and what to do. The replay that was on screen carries on.
- The limits above are constants in the domain's rules module.

## Acceptance criteria

- **AC-1:** Given a made-up Android file with paths, visits and trips, when it is read, then the journey has their points in time order at the right places and times, and an unreadable entry is skipped and counted. — `packages/web/test/timeline-import.test.ts`
- **AC-2:** Given the built site, when a visitor chooses a made-up Android file, then its path replays and clears the dark, the date shown is the file's, and the page makes no network request after the choice and leaves nothing in browser storage. — `packages/web/test/timeline-import.e2e.test.ts`
- **AC-3:** Given a file named `Timeline.json` or `location-history.json` in any folder of the repo, when git is asked, then it is ignored. — `packages/web/test/timeline-import.test.ts`
- **AC-4:** Given a file with travel inside and outside the region, when it is read, then only the points inside are in the journey, and the days inside and the days in total are counted. — `packages/web/test/timeline-import.test.ts`
- **AC-5:** Given a file that is not JSON, is an older Takeout file, or has no travel, when it is read, then it is refused with a different message for each, and no message contains text from the file. — `packages/web/test/timeline-import.test.ts`
- **AC-6:** Given the built site at 360 px and 1280 px wide, when a visitor chooses a refused file, or one with no travel in this region, then the page says why, names the other region if the travel is there, the earlier replay carries on, and the page never scrolls sideways. — `packages/web/test/timeline-import.e2e.test.ts`
- **AC-7:** Given points with one GPS error among them, and a real flight, when they are cleaned, then the error is gone and the flight is still there. — `packages/web/test/timeline-import.test.ts`
- **AC-8:** Given ten years of made-up daily travel, when it is thinned, then every dropped point is within 0.5 km of the path that is left, and fewer than a fifth of the points remain. — `packages/web/test/timeline-import.test.ts`
- **AC-9:** Given visits of 1 and 5 hours, two visits 0.5 km apart, and a visit marked as home, when the stops are made, then the 1-hour visit has no icon, the two near visits share one, and the home one is labelled "Home". — `packages/web/test/timeline-import.test.ts`
- **AC-10:** Given the same made-up travel as an iPhone file and as an Android file, when both are read, then the journeys are equal. — `packages/web/test/timeline-import.test.ts`
- **AC-11:** Given the built site, when a visitor opens the export steps, then the steps for Android and for iPhone are shown, with the promise that the file stays on the device. — `packages/web/test/timeline-import.e2e.test.ts`
- **AC-12 (live procedure):** Given a private preview page and the owner's own phone, when the owner exports their Timeline by following the page's steps and chooses the file there, then the steps match the phone, the replay shows their travel in the region, and with the frame counter on it reads a median of 30 or more. The owner reports only these answers, and never sends the file. — results recorded below after merge.

## Slices

| #   | ACs                 | What ships                                                                                     | Est. core lines |
| --- | ------------------- | ---------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3    | Walking skeleton: choose an Android file and watch it replay, with nothing leaving the device. | 380             |
| 2   | AC-4, AC-5, AC-6    | Plain messages for travel outside the region and for files that can't be used.                 | 300             |
| 3   | AC-7, AC-8, AC-9    | Real histories look right: GPS errors dropped, long files thinned, icons for stays.            | 320             |
| 4   | AC-10, AC-11, AC-12 | iPhone files, and the export steps.                                                            | 220             |

## Open questions

Each has a default answer that applies if nobody answers.

- **What happens to travel outside Utah and Japan?** → default: A.

  | Option                                                                | Basis          | Evidence                                                                                                             | Source                               |
  | --------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
  | **A. Leave it out, and say how much was left out (recommended)**      | data, judgment | The site has detailed maps of two regions only. This tests real files soonest, and adds no new map.                  | `packages/web/src/domain/regions.ts` |
  | B. Add a plain world map first: coasts and borders, no towns or roads | judgment       | Everyone sees all their travel, but it is a third map with new distances and data, and it delays reading real files. |                                      |
  | C. Build the full worldwide map before this                           | judgment       | The best result, but the longest wait. It needs hosting, and real files stay untested until it is done.              |                                      |

- **How much history does one replay show?** → default: A.

  | Option                                                       | Basis    | Evidence                                                                                                           | Source |
  | ------------------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------ | ------ |
  | **A. Everything in the region, in 60 seconds (recommended)** | judgment | It clears the most map and needs no choice from the visitor. Many years will go by fast until dates can be chosen. |        |
  | B. Only the latest 12 months in the region                   | judgment | A calmer replay, but it hides older trips, which may be the ones worth seeing.                                     |        |

## Decisions

Product-owner decisions, dated.

- 2026-12-25: everything is processed on the visitor's device, with no upload and no accounts (from `replay-prototype`).
- 2026-12-27: spec approved by Sam as written, with the default answers to the open questions: travel outside Utah and Japan is left out and counted, and one replay shows everything in the region.

## Dependencies

- [replay-prototype](replay-prototype.md) and [japan-replay](japan-replay.md): the replay, its rules and the two regions.
- The file formats have no official description. They were read on 2026-12-27 from a [published field list for Android files](https://pkg.go.dev/github.com/bobg/lohi/schema) and a [comparison of Android and iPhone files](https://time-mile.com/guides/timeline-json-format/). Google can change them, so the reader stays apart from the rest of the site, and AC-12 checks it against a real file.

## Live procedure results

- AC-12: done 2026-12-28 (Sam's local date), after [PR 73](https://github.com/sam-bush-projects/travel-map/pull/73) merged. Pass.
  - Page: the private preview of the Utah map, with the frame counter always on. It had the changes of both pull requests named here.
  - The steps match the phone: yes, on an iPhone, model not given. The Android steps were not checked on a phone.
  - The replay shows the travel in the region: yes. Sam: "Yeah it worked".
  - Median frame rate: 59 (goal: 30 or more).
  - The first try used an empty export, `[ ]`, and the page's words about it were missed. Fixed in [PR 78](https://github.com/sam-bush-projects/travel-map/pull/78): an empty export has its own message, and every refusal is in a filled box.
  - Sam also attached the file in the project, unasked. The session that built slice 4 counted its entries and read none of its places: the reader took every entry. Nothing from the file is in the repo.
  - Asked for: zoom in on a small area of travel, and out as it grows. That is work of its own.
