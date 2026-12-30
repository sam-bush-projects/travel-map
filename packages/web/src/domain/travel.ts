import { thinned, withoutErrors, withPlaces } from "./cleaning.js";
import { clockOf } from "./dates.js";
import type { Place } from "./geo.js";
import type { Region } from "./regions.js";
import type { Journey, Point } from "./replay.js";
import { unrolled } from "./unroll.js";

/**
 * The part of a journey inside a region's bounds, and on how many days: of travel there, and of
 * travel anywhere. A day is a date in the region's time zone, or with none the file's own date.
 */
export function inRegion(journey: Journey, { bounds, timeZone }: Region) {
  const [west, south, east, north] = bounds;
  const clock = clockOf(timeZone);
  const inside = ({ lon, lat }: Place) =>
    lon >= west && lon <= east && lat >= south && lat <= north;
  const points: Point[] = [];
  const [days, allDays] = [new Set<number>(), new Set<number>()];
  for (const point of journey.points) {
    const day = Math.floor(clock(point) / 86_400_000);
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
 * Thinning takes longitudes as they are, so the date line is dealt with before it.
 */
export function travelIn(journey: Journey, region: Region) {
  const found = inRegion(withoutErrors(journey), region);
  return { ...found, journey: thinned(withPlaces(unrolled(found.journey))) };
}
