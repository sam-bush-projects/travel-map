import { place } from "./journey.js";
import type { Journey, Point, Stop } from "./replay.js";

// Reads an Android phone's Timeline export. Errors are fixed words: none may quote the file.

const CHOOSE = "Choose the Timeline.json file exported from Google Maps on an Android phone.";
const NOT_JSON = `This file is not JSON. ${CHOOSE}`;
const TAKEOUT = `This is an older Google Takeout file. ${CHOOSE}`;
const NO_TRAVEL = `This file has no travel that can be read. ${CHOOSE}`;

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields => {
  if (typeof value !== "object" || value === null) throw new Error(NO_TRAVEL);
  return value as Fields;
};

/** A point from the file's "38.5733°, -109.5498°" and its ISO 8601 time. */
function point(where: unknown, when: unknown): Point {
  const found = /^\s*(-?[\d.]+)°?\s*,\s*(-?[\d.]+)°?\s*$/.exec(String(where));
  const time = Date.parse(String(when));
  if (!found || Number.isNaN(time)) throw new Error(NO_TRAVEL);
  return { time, ...place({ lat: Number(found[1]), lon: Number(found[2]) }, "A point") };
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
    if (!Array.isArray(timelinePath)) throw new Error(NO_TRAVEL);
    return timelinePath.map((step) => {
      const { point: where, time } = fields(step);
      return point(where, time);
    });
  }
  if (visit !== undefined) {
    const { hierarchyLevel, topCandidate } = fields(visit);
    if (Number(hierarchyLevel) > 0) return []; // a visit inside another visit
    const { latLng } = fields(fields(topCandidate).placeLocation);
    const [from, to] = [point(latLng, startTime), point(latLng, endTime)];
    const label = labelOf(fields(topCandidate).semanticType);
    stops.push({ lon: from.lon, lat: from.lat, start: from.time, end: to.time, label });
    return [from, to];
  }
  if (activity !== undefined) {
    const { start, end } = fields(activity);
    return [point(fields(start).latLng, startTime), point(fields(end).latLng, endTime)];
  }
  return []; // something else, which holds no travel
}

/** The file's travel in time order, and how many entries could not be read. */
export function readTimeline(text: string): { journey: Journey; skipped: number } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(NOT_JSON); // the parser's own message quotes the file
  }
  const { semanticSegments, locations, timelineObjects } = fields(data);
  if (locations !== undefined || timelineObjects !== undefined) throw new Error(TAKEOUT);
  if (!Array.isArray(semanticSegments)) throw new Error(NO_TRAVEL);
  const points: Point[] = [];
  const stops: Stop[] = [];
  let skipped = 0;
  for (const entry of semanticSegments) {
    try {
      for (const made of pointsOf(entry, stops)) points.push(made);
    } catch {
      skipped++;
    }
  }
  if (!points.length) throw new Error(NO_TRAVEL);
  points.sort((a, b) => a.time - b.time); // stable
  stops.sort((a, b) => a.start - b.start);
  return { journey: { points, stops }, skipped };
}
