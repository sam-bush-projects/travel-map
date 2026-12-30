import { clockOf } from "./domain/dates.js";
import { positionAt, type Point, type Timeline } from "./domain/replay.js";
import { REPLAY_SECONDS } from "./domain/rules.js";

// The button's two pictures, in a 24 by 24 square. Our own art.
const PLAY = "M7 4l13 8-13 8z";
const PAUSE = "M6 4h4v16H6zM14 4h4v16h-4z";

/** The median frame rate of the current replay, shown in a corner of the page. */
function frameCounter() {
  const text = document.body.appendChild(document.createElement("p"));
  text.className = "fps";
  let gaps: number[] = []; // milliseconds between frames
  let due = 1000; // sorting every frame would slow what is being counted

  function show() {
    if (!gaps.length) return;
    due = 1000;
    const median = [...gaps].sort((a, b) => a - b)[gaps.length >> 1]!;
    text.textContent = `Median ${Math.round(1000 / median)} fps`;
  }
  function add(gap: number) {
    gaps.push(gap);
    due -= gap;
    if (due <= 0) show();
  }
  function reset() {
    gaps = [];
    due = 1000;
    text.textContent = "";
  }
  return { add, show, reset };
}

/**
 * The replay's clock, with its button, slider and date. It owns the replay second,
 * and calls `changed` each time the clock or the slider moves it, `played` when the visitor presses play,
 * and `playingChanged` when the replay starts or stops playing.
 */
export function replayControls(
  timeline: Timeline,
  timeZone: string | undefined,
  changed: (position: Point) => void,
  played: () => void,
  playingChanged: (playing: boolean) => void,
) {
  const clock = clockOf(timeZone);
  const dates = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
  const box = document.querySelector<HTMLFieldSetElement>("#controls")!;
  const button = box.querySelector("button")!;
  const slider = box.querySelector("input")!;
  const output = box.querySelector("output")!;
  const wantsFps = new URLSearchParams(location.search).get("fps") === "1";
  const counter = wantsFps ? frameCounter() : undefined;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let second = still ? REPLAY_SECONDS : 0;
  let playing = false;
  let request = 0;
  let last: number | undefined; // the time of the frame before

  function render(position: Point) {
    slider.value = String(second);
    const date = dates.format(clock(position));
    if (output.value === date) return;
    output.value = date;
    slider.setAttribute("aria-valuetext", date);
  }

  function seek(to: number) {
    second = to;
    const position = positionAt(timeline, second);
    render(position);
    changed(position);
  }

  function setPlaying(value: boolean) {
    playing = value;
    button.ariaLabel = playing ? "Pause" : "Play";
    button.querySelector("path")!.setAttribute("d", playing ? PAUSE : PLAY);
    playingChanged(playing);
  }

  function frame(now: number) {
    if (last !== undefined) {
      const gap = Math.max(0, now - last);
      counter?.add(gap);
      seek(Math.min(REPLAY_SECONDS, second + gap / 1000));
      if (second === REPLAY_SECONDS) return pause();
    }
    last = Math.max(now, last ?? now);
    request = requestAnimationFrame(frame);
  }

  function play() {
    if (second === REPLAY_SECONDS) {
      counter?.reset();
      seek(0);
    }
    setPlaying(true);
    last = undefined;
    request = requestAnimationFrame(frame);
  }

  function pause() {
    cancelAnimationFrame(request);
    setPlaying(false);
    counter?.show();
  }

  button.addEventListener("click", () => {
    if (playing) return pause();
    played();
    play();
  });
  slider.addEventListener("input", () => {
    pause();
    seek(slider.valueAsNumber);
  });
  // The time a tab spends hidden is not part of the replay.
  document.addEventListener("visibilitychange", () => (last = undefined));
  slider.max = String(REPLAY_SECONDS);
  render(positionAt(timeline, second));

  return {
    second: () => second,
    /**
     * For after work that held the page up: that time is not part of the replay. The next frame
     * may be stamped with a time from before the work ended.
     */
    restartClock: () => void (last = performance.now()),
    /** Starts over with another journey, once the map is ready. */
    load(next: Timeline) {
      pause();
      counter?.reset();
      timeline = next;
      seek(still ? REPLAY_SECONDS : 0);
      if (!still) play();
    },
    /** For when the map is ready: plays, unless the visitor asks for less motion. */
    start() {
      box.disabled = false;
      if (!still) play();
    },
    disable() {
      pause();
      box.disabled = true;
    },
  };
}
