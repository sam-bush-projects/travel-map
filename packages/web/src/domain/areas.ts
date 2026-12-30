import { kmBetween } from "./geo.js";
import type { Timeline } from "./replay.js";
import { AREA_KM } from "./rules.js";

/**
 * The travel split where two points in a row are far apart, such as by a long flight. Each area
 * is a timeline of its own points, with their replay seconds unchanged.
 */
export function areasOf({ points }: Timeline): Timeline[] {
  const areas: Timeline[] = [];
  for (let from = 0, to = 1; to <= points.length; to++) {
    if (to < points.length && kmBetween(points[to - 1]!, points[to]!) <= AREA_KM) continue;
    areas.push({ points: points.slice(from, to) });
    from = to;
  }
  return areas;
}
