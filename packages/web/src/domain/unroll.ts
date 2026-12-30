import type { Journey } from "./replay.js";

/**
 * The journey with the world cut at the widest gap in its longitudes: every place west of the cut
 * gets 360 more degrees. So travel on both sides of the date line is side by side, in one piece.
 * When the widest gap is the one across 180°, or ties with it, nothing changes.
 */
export function unrolled(journey: Journey): Journey {
  const { points, stops } = journey;
  const lons = new Float64Array(points.length + stops.length);
  points.forEach((p, i) => (lons[i] = p.lon));
  stops.forEach((s, i) => (lons[points.length + i] = s.lon));
  lons.sort();
  let widest = lons.length ? lons[0]! + 360 - lons[lons.length - 1]! : 0; // across 180°
  let cut: number | undefined; // the longitude just east of the widest gap, when it is another
  for (let i = 1; i < lons.length; i++) {
    const gap = lons[i]! - lons[i - 1]!;
    if (gap > widest) [widest, cut] = [gap, lons[i]!];
  }
  if (cut === undefined) return journey;
  const east = <T extends { lon: number }>(place: T) =>
    place.lon < cut ? { ...place, lon: place.lon + 360 } : place;
  return { points: points.map(east), stops: stops.map(east) };
}
