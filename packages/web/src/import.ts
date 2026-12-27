import type { Journey } from "./domain/replay.js";
import { readTimeline } from "./domain/timeline-file.js";

const REFUSED =
  "This file could not be used. Choose the Timeline.json file exported from Google Maps on an Android phone.";

/**
 * The button that reads a visitor's Timeline file, here in the browser, and the words about it.
 * Nothing from the file is stored or logged. `chosen` puts its journey on the map.
 */
export function fileChooser(chosen: (journey: Journey) => void) {
  const row = document.querySelector<HTMLElement>("#import")!;
  const button = row.querySelector("button")!;
  const input = row.querySelector("input")!;
  const status = row.querySelector<HTMLElement>('[role="status"]')!;
  let showing = status.textContent; // whose travel is on the map

  async function read(file: File) {
    button.disabled = true;
    status.textContent = "Reading your file…";
    // Reading holds up the page, so the words are painted first.
    await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
    try {
      const { journey, skipped } = readTimeline(await file.text());
      chosen(journey);
      showing = "This is your travel.";
      const note = skipped ? ` Unreadable entries skipped: ${skipped}.` : "";
      status.textContent = showing + note;
    } catch {
      // The error is dropped: the page and the console never quote the file.
      status.textContent = `${REFUSED} ${showing}`;
    }
    button.disabled = false;
  }

  button.addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    input.value = ""; // so that the same file can be chosen again
    if (file) void read(file);
  });
  // The Back button can restore a page as it was left, travel and all.
  addEventListener("pageshow", (event) => {
    if (event.persisted) location.reload();
  });

  // For when no request is left in flight: none may follow the choice of a file.
  return () => void (button.disabled = false);
}
