import { kmBetween, kmToLeg } from "./geo.js";
import { apart, runEnd, type Journey, type Point, type Stop } from "./replay.js";
import * as rules from "./rules.js";

// Makes a real history fit to replay. Each step takes a journey and gives a journey.

const HOUR_MS = 3_600_000;
const FORCED_EVERY = 1000; // so that thinning's work can't grow with the square of the length

/** Drops each point that only an impossible speed reaches and leaves, with its sides close by. */
export function withoutErrors(journey: Journey): Journey {
  const tooFast = (a: Point, b: Point) =>
    kmBetween(a, b) > (rules.ERROR_KMH * Math.abs(b.time - a.time)) / HOUR_MS;
  const points: Point[] = [];
  journey.points.forEach((point, i) => {
    // The last point kept, so that errors between good points don't take those with them.
    const [before, after] = [points.at(-1), journey.points[i + 1]];
    const error =
      before &&
      after &&
      tooFast(before, point) &&
      tooFast(point, after) &&
      kmBetween(before, after) <= rules.ERROR_KM;
    if (!error) points.push(point);
  });
  return { ...journey, points };
}

/** One stop for each place where a visit was long, with the first name such a visit gives it. */
export function withPlaces(journey: Journey): Journey {
  const places: Stop[] = [];
  for (const stop of journey.stops) {
    if (stop.end - stop.start < rules.STOP_HOURS * HOUR_MS) continue;
    const found = places.find((place) => kmBetween(place, stop) <= rules.STOP_KM);
    if (!found) places.push({ ...stop });
    else found.label ||= stop.label;
  }
  return { ...journey, stops: places };
}

/** The points thinning never drops: the ends of the path, of jumps, of stays and of stops. */
function anchors({ points, stops }: Journey): Uint8Array {
  const keep = new Uint8Array(points.length);
  const times = new Set(stops.flatMap(({ start, end }) => [start, end]));
  points.forEach((point, i) => {
    if (i % FORCED_EVERY === 0 || i === points.length - 1 || times.has(point.time)) keep[i] = 1;
    if (i && apart(points[i - 1]!, point) > rules.JUMP_KM) keep[i - 1] = keep[i] = 1;
  });
  for (let from = 0; from < points.length; from++) {
    const first = points[from]!;
    const to = runEnd(points, first, from);
    if (points[to]!.time - first.time < rules.STOP_HOURS * HOUR_MS) continue;
    keep[from] = keep[to] = 1;
    from = to - 1;
  }
  return keep;
}

/** Drops the points that the path stays close to without (Douglas-Peucker). */
export function thinned(journey: Journey): Journey {
  const { points } = journey;
  const keep = anchors(journey);
  const pieces: [number, number][] = [];
  for (let i = 1, from = 0; i < points.length; i++)
    if (keep[i]) {
      pieces.push([from, i]);
      from = i;
    }
  while (pieces.length) {
    const [from, to] = pieces.pop()!;
    if (to - from < 2) continue;
    const [a, b] = [points[from]!, points[to]!];
    let [split, worst] = [0, rules.THIN_KM];
    for (let i = from + 1; i < to; i++) {
      const km = kmToLeg(points[i]!, a, b);
      if (km > worst) [split, worst] = [i, km];
    }
    // The replay would take a leg this long as a jump, or shorten one this slow.
    if (!split && (apart(a, b) > rules.JUMP_KM || b.time - a.time >= rules.STAY_HOURS * HOUR_MS))
      split = (from + to) >> 1;
    if (!split) continue;
    keep[split] = 1;
    pieces.push([from, split], [split, to]);
  }
  return { ...journey, points: points.filter((_, i) => keep[i]) };
}
