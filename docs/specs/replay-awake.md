---
status: implemented # draft | approved | implemented | superseded
phase: product
packages: [web]
evidence-date: 2026-12-30
---

# replay-awake: the screen stays on until the replay ends

## Problem

Sam tried the live site on a phone and said: "Only issue is screen falls asleep before done playing". A replay runs for a minute and nobody touches the screen while they watch it, so a phone with a short screen timeout turns it off part way through.

## Scope

**In:**

- The screen stays on while a replay plays: the made-up journeys and a visitor's own file.

**Out:** (each item says where it goes instead)

- Browsers without the Screen Wake Lock (iPhones before iOS 16.4) → nowhere: they play as they do today. The known workaround, a hidden looping video, is not worth its weight.
- A setting to turn this off → a later spec, if anyone asks.

## Behaviour

- **While playing.** The page asks the browser to keep the screen on (the Screen Wake Lock) when a replay starts to play. It shows no prompt and no message.
- **Otherwise.** It lets go when the replay is paused, ends, is moved with the slider, or stops on an error. The phone's own timeout then applies.
- **Leaving the page.** The browser lets go when the page is hidden. If a replay is still playing when the page comes back, the page asks again.
- **First tap.** Safari allows this only after the visitor has touched the page, and the replay starts by itself. So a tap anywhere asks too: at once if a replay is playing, and otherwise only to get the permission, letting go straight away. After that, Safari allows it until the page is reloaded.
- **Known gap.** On an iPhone, a replay that starts by itself and is never touched can still go dark. No page can change that.
- **Refusal.** If the browser refuses, or lets go early (for example on low battery), the replay carries on and nothing is shown. The page asks again at the next play, tap or return to the page, not in a loop.
- **Headers and privacy.** The site's headers stay as they are: they do not block this. Nothing is sent or stored.

Sources, read on the evidence date: the [W3C draft](https://www.w3.org/TR/2026/WD-screen-wake-lock-20260929/) (allowed for a page's own host by default, released when hidden, may be refused on low battery), [WebKit's source](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/Modules/screen-wake-lock/WakeLock.cpp) (needs a tap once per page) and [browser support](https://caniuse.com/wake-lock).

## Acceptance criteria

The tests stand in for the browser's wake lock, to count what is held. AC-1 also uses Chrome's own.

- **AC-1:** Given the built site with its own headers, when a replay starts, then Chrome's own wake lock is granted. When it is paused, moved with the slider or reaches the end, then no lock is held, also when the pause comes before the browser has answered. When play is pressed again, then one lock is held. — `packages/web/test/replay-awake.e2e.test.ts`
- **AC-2:** Given a playing replay, when the page is hidden and shown again, then one lock is held again. Given a paused replay, when the same happens, then none is. — `packages/web/test/replay-awake.e2e.test.ts`
- **AC-3:** Given a browser that refuses until the page is tapped, when the opening replay is playing and the visitor taps the map, then one lock is held. When the visitor instead pauses, chooses a made-up file and it plays, then one lock is held. — `packages/web/test/replay-awake.e2e.test.ts`
- **AC-4:** Given a browser that always refuses, one that lets go early, and one with no wake lock, when a replay plays, then it reaches the end with no alert and no page error, and the page does not ask in a loop. — `packages/web/test/replay-awake.e2e.test.ts`
- **AC-5 (live procedure):** Given the published site and a phone with its screen timeout at 30 seconds and low power mode off, when the owner opens the site, presses pause then play, and leaves the phone alone, then the screen stays on until the replay ends, and turns off by itself afterwards. — results recorded below after merge.

## Slices

| #   | ACs                          | What ships                                                                   | Est. core lines |
| --- | ---------------------------- | ---------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the screen stays on while any replay plays, and only then. | 260             |

## Open questions

None open.

## Decisions

Product-owner decisions, dated.

- 2026-12-30: Sam, after trying the live site on a phone: "Only issue is screen falls asleep before done playing".
- 2026-12-30: spec approved by Sam as written, with the iPhone gap named.

## Dependencies

- [replay-prototype](replay-prototype.md): the replay's clock and controls.
- [public-launch](public-launch.md): the headers the site is served with.

## Live procedure results

- 2026-12-30: **AC-5 passed.** Sam, on a Google Pixel, with the published site after PR 96 merged: "it stayed on until the replay ended", then "turned off after 30 seconds after replay". No iPhone was tried.
