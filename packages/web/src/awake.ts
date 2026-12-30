/**
 * Keeps the screen on while a replay plays (Screen Wake Lock). Returns what to call when a replay
 * starts or stops playing. Without the API, or when refused, nothing happens and nothing is said.
 */
export function keepAwake(): (playing: boolean) => void {
  let playing = false;
  let allowed = false; // a lock has been granted once
  let held: WakeLockSentinel | undefined;

  const holding = () => held?.released === false;

  async function ask() {
    if (!("wakeLock" in navigator) || holding()) return;
    try {
      // No await before this: Safari needs the first request to be made during a tap.
      const lock = await navigator.wakeLock.request("screen");
      allowed = true;
      // The answer can come after a pause, or after another request's.
      if (playing && !holding()) held = lock;
      else await lock.release();
    } catch {
      // Refused: the next play, tap or return to the page asks again.
    }
  }

  // The browser lets go when the page is hidden.
  document.addEventListener("visibilitychange", () => {
    if (playing && !document.hidden) void ask();
  });
  // Safari allows a lock only after a request made during a tap, so until then any tap asks.
  addEventListener(
    "click",
    () => {
      if (playing || !allowed) void ask();
    },
    true,
  );

  return (value) => {
    playing = value;
    if (playing) return void ask();
    void held?.release();
    held = undefined;
  };
}
