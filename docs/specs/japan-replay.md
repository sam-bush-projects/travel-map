---
status: implemented # draft | approved | implemented | superseded
phase: product
packages: [web]
evidence-date: 2026-12-27
---

# japan-replay: the same replay, across Japan

## Problem

The replay prototype shows one region, Utah, and its owner says it feels like exploring. The site has no second region, so nobody can see how the replay works for a country five times as long. Sam asked for a Japan version.

## Scope

**In:**

- A Japan page beside the Utah page, each with a link to the other.
- Japan's main islands, Kyushu to Hokkaido, in the same light street-map look: coast, prefecture borders, lakes, parks, main roads, Shinkansen lines, city names in English and landmarks.
- One made-up journey: a flight from Tokyo to Kagoshima, then north by train to Asahikawa, from March to May.
- Settings for each region: its bounds, data folder, time zone and distances.

**Out:** (each item says where it goes instead)

- Okinawa and the far southern islands → a later spec.
- A map that zooms in and follows the path → a later spec, for every region.
- Real exports → `timeline-import`.

## Behaviour

- The Utah page looks and behaves as it does now.
- The Japan page follows every rule of [replay-prototype](replay-prototype.md), except its distances: ground within 40 km of the path is clear and fades to dark at 65 km, and a landmark lights up within 40 km. Utah's 15 km would be about 4 pixels on a phone.
- A leg of more than 50 km is still a jump, so no train leg in the data is longer.
- Dates on the Japan page are in Japan time.
- Below zoom 6, icons are smaller, so that they don't cover the path.
- Neighbouring countries are plain land, with no names or borders.
- The journey is one file, so another route can replace it with no code change.
- When part of Japan's data fails to load, the page says so and the replay carries on.

## Acceptance criteria

- **AC-1:** Given the built site, when the Japan page opens in a real browser, then the map draws Japan, the path moves within 5 s, and every request goes to the site's own host. — `packages/web/test/japan.e2e.test.ts`
- **AC-2:** Given Japan's distances, when the cleared ground is computed, then a place 35 km from the travelled path is clear and one 70 km away is dark, and with Utah's distances a place 30 km away is still dark. — `packages/web/test/reveal.test.ts`
- **AC-3:** Given Japan's committed journey, when it is loaded, then it is accepted, its only jump is the flight, and all its points are inside Japan's bounds. — `packages/web/test/japan.test.ts`
- **AC-4:** Given the Japan page, when the map has loaded, then the coast, prefecture borders, lakes, parks, main roads, Shinkansen lines and city names are drawn and the map credits are visible. Given a Japan data file that fails to load, then the page says part of the map is missing and the replay carries on. — `packages/web/test/japan.e2e.test.ts`
- **AC-5:** Given either region's page at 360 px and 1280 px wide, when the visitor follows its link to the other region, then that region's replay opens, and neither page scrolls sideways. — `packages/web/test/japan.e2e.test.ts`

## Slices

| #   | ACs              | What ships                                                                                      | Est. core lines |
| --- | ---------------- | ----------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3 | Walking skeleton: settings for each region, Japan's data script, and a Japan page that replays. | 390             |
| 2   | AC-4, AC-5       | Japan's full map look, and links between the two regions.                                       | 200             |

## Open questions

None open.

## Decisions

Product-owner decisions, dated.

- 2026-12-27: Sam: "it would be fun if there was a japan version too".
- 2026-12-27: spec approved by Sam, after trying a private preview of the Japan page.

## Dependencies

- [replay-prototype](replay-prototype.md): the replay, its rules and its controls.

## Live procedure results

None: this spec has no live procedure.
