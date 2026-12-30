import { place } from "./journey.js";
import type { Journey, Point, Stop } from "./replay.js";

// Reads the Timeline export of an Android phone or an iPhone. Errors are fixed words: none may quote the file.
// Each also has the id of its help in `public/guide.html`.

export const refusal = (help: string, words: string) => Object.assign(new Error(words), { help });

const CHOOSE =
  "Choose Timeline.json (Android) or location-history.json (iPhone), exported from Google Maps.";
const notJson = () => refusal("not-json", `This file is not JSON. ${CHOOSE}`);
const takeout = () => refusal("takeout", `This is an older Google Takeout file. ${CHOOSE}`);
const empty = () =>
  refusal(
    "empty",
    "This export is empty: the phone had no Timeline saved. In Google Maps, tap your profile picture, then Your Timeline. No trips there? Export from the phone that has them.",
  );
const noTravel = () => refusal("no-travel", `This file has no travel that can be read. ${CHOOSE}`);

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields => {
  if (typeof value !== "object" || value === null) throw noTravel();
  return value as Fields;
};

/**
 * A point from the file's place and time. An Android file writes a place as "38.5733°, -109.5498°",
 * alone or under `latLng`, and an iPhone file as "geo:38.5733,-109.5498".
 */
function point(where: unknown, time: number): Point {
  const text = typeof where === "string" ? where : fields(where).latLng;
  const found = /^\s*(?:geo:)?(-?[\d.]+)°?\s*,\s*(-?[\d.]+)°?\s*$/.exec(String(text));
  if (!found || Number.isNaN(time)) throw noTravel();
  return { time, ...place({ lat: Number(found[1]), lon: Number(found[2]) }, "A point") };
}

const timeOf = (iso: unknown) => Date.parse(String(iso));

/** A path point's own time, or in an iPhone file its minutes after the entry's start. */
function stepTime(step: Fields, startTime: unknown): number {
  if (step.time !== undefined) return timeOf(step.time);
  const offset = step.durationMinutesOffsetFromStartTime;
  // Not Number() alone: it makes 0 of null and of an empty string.
  const written =
    typeof offset === "number" || (typeof offset === "string" && offset.trim() !== "");
  const time = timeOf(startTime) + (written ? Number(offset) : NaN) * 60_000;
  return new Date(time).getTime(); // NaN when it is too far off to be a date
}

/** "Home" or "Work" from the last word of the file's kind of place, such as "INFERRED_HOME". */
function labelOf(semanticType: unknown): string {
  const word = /(?:^|[_ ])(home|work)$/i.exec(String(semanticType))?.[1]?.toLowerCase();
  return word === "home" ? "Home" : word === "work" ? "Work" : "";
}

/**
 * One entry's points: a path's own, or the two ends of a visit or a trip. A visit is added to
 * the stops too.
 */
function pointsOf(entry: unknown, stops: Stop[]): Point[] {
  const { startTime, endTime, timelinePath, visit, activity } = fields(entry);
  if (timelinePath !== undefined) {
    if (!Array.isArray(timelinePath)) throw noTravel();
    return timelinePath.map((item) => {
      const step = fields(item);
      return point(step.point, stepTime(step, startTime));
    });
  }
  if (visit !== undefined) {
    const { hierarchyLevel, topCandidate } = fields(visit);
    if (Number(hierarchyLevel) > 0) return []; // a visit inside another visit
    const { placeLocation } = fields(topCandidate);
    const from = point(placeLocation, timeOf(startTime));
    const to = point(placeLocation, timeOf(endTime));
    const label = labelOf(fields(topCandidate).semanticType);
    stops.push({ lon: from.lon, lat: from.lat, start: from.time, end: to.time, label });
    return [from, to];
  }
  if (activity !== undefined) {
    const { start, end } = fields(activity);
    return [point(start, timeOf(startTime)), point(end, timeOf(endTime))];
  }
  return []; // something else, which holds no travel
}

/** The file's travel in time order, and how many entries could not be read. */
export function readTimeline(text: string): { journey: Journey; skipped: number } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw notJson(); // the parser's own message quotes the file
  }
  const { semanticSegments, locations, timelineObjects } = fields(data);
  if (locations !== undefined || timelineObjects !== undefined) throw takeout();
  // An iPhone file is the list of entries itself.
  const entries: unknown = Array.isArray(data) ? data : semanticSegments;
  if (!Array.isArray(entries)) throw noTravel();
  if (!entries.length) throw empty();
  const points: Point[] = [];
  const stops: Stop[] = [];
  let skipped = 0;
  for (const entry of entries) {
    try {
      for (const made of pointsOf(entry, stops)) points.push(made);
    } catch {
      skipped++;
    }
  }
  if (!points.length) throw noTravel();
  points.sort((a, b) => a.time - b.time); // stable
  stops.sort((a, b) => a.start - b.start);
  return { journey: { points, stops }, skipped };
}
