import { thinned, withoutErrors, withPlaces } from "./cleaning.js";
import type { Place } from "./geo.js";
import type { Region } from "./regions.js";
import type { Journey, Point } from "./replay.js";

// Time zones are whole quarter hours from UTC, so a date only changes between two of them.
const QUARTER_HOUR = 900_000;

/**
 * The part of a journey inside a region's bounds, and on how many days: of travel there, and of
 * travel anywhere. A day is a date in the region's time zone.
 */
export function inRegion(journey: Journey, { bounds, timeZone }: Region) {
  const [west, south, east, north] = bounds;
  const dates = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone });
  const inside = ({ lon, lat }: Place) =>
    lon >= west && lon <= east && lat >= south && lat <= north;
  const points: Point[] = [];
  const [days, allDays] = [new Set<string>(), new Set<string>()];
  let quarter = NaN;
  let day = "";
  for (const point of journey.points) {
    // A date is slow to work out, and a long history has many points in each quarter hour.
    const now = Math.floor(point.time / QUARTER_HOUR);
    if (now !== quarter) [quarter, day] = [now, dates.format(point.time)];
    allDays.add(day);
    if (!inside(point)) continue;
    points.push(point);
    days.add(day);
  }
  const stops = journey.stops.filter(inside);
  return { journey: { points, stops }, days: days.size, allDays: allDays.size };
}

/**
 * A file's travel in a region, cleaned and ready to replay, with the days as `inRegion()` counts
 * them. Errors go first, so that a far one adds no day, and stops before thinning keeps their points.
 */
export function travelIn(journey: Journey, region: Region) {
  const found = inRegion(withoutErrors(journey), region);
  return { ...found, journey: thinned(withPlaces(found.journey)) };
}
