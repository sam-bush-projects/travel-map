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
  const points: Point[] = [];
  const [days, allDays] = [new Set<string>(), new Set<string>()];
  let quarter = NaN;
  let day = "";
  for (const point of journey.points) {
    // A date is slow to work out, and a long history has many points in each quarter hour.
    const now = Math.floor(point.time / QUARTER_HOUR);
    if (now !== quarter) [quarter, day] = [now, dates.format(point.time)];
    allDays.add(day);
    const { lon, lat } = point;
    if (lon < west || lon > east || lat < south || lat > north) continue;
    points.push(point);
    days.add(day);
  }
  return { journey: { ...journey, points }, days: days.size, allDays: allDays.size };
}
