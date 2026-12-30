---
spec: docs/specs/replay-awake.md
---

# replay-awake: handoff

## Plan

Reviewed 2026-12-30 by the main session.

All tests are in `packages/web/test/replay-awake.e2e.test.ts`, in `describe("replay-awake")`. AC-5 is a live procedure with a row in `docs/setup.md`.

| AC   | Test titles                                                                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | Chrome's own lock is held while a replay plays, and not when paused, moved or ended. A pause before the browser has answered leaves no lock held. |
| AC-2 | Asks again when the page comes back, only if a replay is playing.                                                                                 |
| AC-3 | A tap on the map keeps the opening replay's screen on. A tap while paused lets a chosen file's replay keep the screen on.                         |
| AC-4 | With a browser that always refuses, lets go early, or has no wake lock, the replay reaches the end without a loop (`it.each`).                    |

Files, in order:

1. **`test/replay-awake.e2e.test.ts`** (new, about 170 lines). Reuses `openSite()`, `Handle` and the made-up Timeline helpers. An init script records each request and each sentinel; "held" is a granted one that is not released.
   - Real mode wraps Chrome's own `request`. The stand-in returns an `EventTarget` with `released` and `release()`; its modes are grant, answer when told, refuse until tapped, always refuse, let go early. "No wake lock" deletes `wakeLock` from `Navigator.prototype`.
   - AC-1: held 1 after start; 0 after pause, slider `fill` and the end; 1 after each new play. Answer when told: pause, answer, 0 held.
   - AC-2: hide the page as `controls.e2e.test.ts` does. The stand-in lets go on hide and refuses while hidden.
   - AC-3: not `navigator.userActivation`, which Playwright's `evaluate` sets and which outlasts the click. A flag set by trusted `pointerup`, `click` and `keydown` (capture, on `window`), cleared by `setTimeout(0)`. A request made while it is set unlocks all later ones.
   - AC-4: start near the end. No page error, no visible alert, and at most about 6 requests.
2. **`src/awake.ts`** (new, about 45 lines). A factory that returns `(playing: boolean) => void`.
   - Asks when playing starts, when the page becomes visible while playing, and on a `click` (capture, on `window`) while playing or while permission was never given.
   - Never skips a tap's request because another is pending, and makes it synchronously in the handler.
   - On a grant, keeps the lock only if a replay still plays and no other lock is held; else releases it at once.
   - A refusal or a missing API is silent. The sentinel's `release` event never asks.
3. **`src/controls.ts`** (about 5 lines): a callback, called from `setPlaying()`, which every start and stop goes through.
4. **`src/main.ts`** (about 5 lines): made before anything is awaited, so a tap while loading counts, and passed to `replayControls()`.
5. **`packages/web/AGENTS.md`**: the spec in the list, a Map row and one gotcha.
6. **`docs/setup.md`**: a Pending live procedures row for AC-5.

Not changed: `public/_headers`.

Answers and risks:

- Real Chrome in CI: `/usr/bin/google-chrome`, headless, grants the lock under the site's headers (tried 2026-12-30). The bundled Chromium refuses it. If a CI run refuses it, grant `screen-wake-lock` to that test's context.
- The "no wake lock" case of AC-4 passes before the code exists. Expected.
- Safari's rule is only modelled in the tests. AC-5 checks it on a phone.

## Slices

| #   | State     | Branch                         | PR  |
| --- | --------- | ------------------------------ | --- |
| 1   | in review | `claude/project-thread-hiwfjf` |     |

## Next session

Start line: `Record the AC-5 result of docs/specs/replay-awake.md`, in a new session from latest main.

Now: branch `claude/project-thread-hiwfjf`, uncommitted none, last `pnpm check` passed, next action after the merge and publish: the owner runs AC-5 on a phone; then record it in the spec and `docs/setup.md`, set the spec to `implemented` and delete this handoff.

Read: the spec and its row in `docs/setup.md`.

Lessons: Safari needs one request made during a tap, and then allows the lock until the page is reloaded.
