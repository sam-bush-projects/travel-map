import { REGIONS, type Region } from "./domain/regions.js";
import type { Journey } from "./domain/replay.js";
import { readTimeline, refusal } from "./domain/timeline-file.js";
import { travelIn } from "./domain/travel.js";

const UNOPENED = "This file could not be opened. Choose it again.";

/** A link to a refusal's help. A host never sees what follows the `#`. */
function helpLink(help: string): HTMLAnchorElement {
  const link = document.createElement("a");
  link.href = `./guide.html#${help}`;
  link.target = "_blank";
  link.textContent = "Help with this file";
  return link;
}

/**
 * The button that reads a visitor's Timeline file, here in the browser, and the words about it.
 * Nothing from the file is stored or logged. `chosen` puts its travel in the region on the map
 * and returns what the replay shows of it. `done` is called as soon as a file has been dealt with,
 * whether or not it was.
 */
export function fileChooser(
  region: Region,
  chosen: (journey: Journey) => { trips: number; skipsRoutine: boolean } | undefined,
  done: () => void,
) {
  const row = document.querySelector<HTMLElement>("#import")!;
  const button = row.querySelector("button")!;
  const input = row.querySelector("input")!;
  const status = row.querySelector<HTMLElement>('[role="status"]')!;
  let showing = status.textContent; // whose travel is on the map
  let off = false; // for good: there is no replay
  let help = ""; // the guide's id for why the last file was refused

  /** Says why the file isn't replayed, in a box that stands out, and whose travel still is. */
  function refuse(why: string, id: string): string {
    help = id;
    status.className = "refused";
    return `${why} ${showing}`;
  }

  /** Puts the file's travel on the map, if it can. Returns what to say about it. */
  async function use(file: File): Promise<string> {
    let found: ReturnType<typeof readTimeline>;
    try {
      const text = await file.text().catch(() => {
        throw refusal("unopened", UNOPENED);
      });
      if (off) return "";
      found = readTimeline(text);
    } catch (error) {
      // These words are fixed: the page never quotes the file.
      const refused = error as ReturnType<typeof refusal>;
      return refuse(refused.message, refused.help);
    }
    const { journey, days, allDays } = travelIn(found.journey, region);
    if (!days) {
      const elsewhere = REGIONS.filter((r) => r !== region && travelIn(found.journey, r).days);
      const names = elsewhere.map((r) => `the ${r.name} map`).join(" and ");
      const why = region.map
        ? "Your file has no travel that the world map can show."
        : names
          ? `Your file has no travel on the ${region.name} map, but has some on ${names}. Choose it again there.`
          : `Your file has no travel on either map: ${REGIONS.map((r) => r.name).join(" or ")}.`;
      return refuse(why, region.map ? "no-travel" : "other-places");
    }
    const paced = chosen(journey);
    const trips = `${paced?.trips} ${paced?.trips === 1 ? "trip" : "trips"}`;
    const shown = `${trips}, ${paced?.skipsRoutine ? "without routine days" : "with every day"}`;
    showing = "This is your travel.";
    const counted = `${days} of ${allDays} ${allDays === 1 ? "day" : "days"}`;
    const note = found.skipped ? ` Unreadable entries skipped: ${found.skipped}.` : "";
    // The world map leaves no travel out, so it only counts the days.
    const travel = region.map
      ? `${days} ${days === 1 ? "day" : "days"}`
      : `${counted} ${days === 1 ? "is" : "are"} on this map`;
    return `Your travel: ${travel}. Showing ${shown}.${note}`;
  }

  async function read(file: File) {
    button.disabled = true;
    status.className = "";
    help = "";
    status.textContent = "Reading your file…";
    // Reading holds up the page, so the words are painted first.
    await new Promise((painted) => requestAnimationFrame(() => setTimeout(painted)));
    const words = await use(file);
    done();
    // With no replay, nothing is said to be on the map: the alert says why.
    if (off) status.className = "";
    status.textContent = off ? "" : words;
    if (help && !off) status.append(" ", helpLink(help));
    button.disabled = off;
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

  return {
    /** For when no request is left in flight: none may follow the choice of a file. */
    enable: () => void (button.disabled = off),
    disable() {
      off = true;
      button.disabled = true;
    },
  };
}
