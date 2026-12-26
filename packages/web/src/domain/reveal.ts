import { kmToLeg, type Place } from "./geo.js";
import { legsOf, positionAt, type Timeline } from "./replay.js";
import { CLEAR_KM, EDGE_KM } from "./rules.js";

/** How clear ground is at this distance from the path: 1 clear, 0 dark. */
export function clearness(km: number): number {
  const t = Math.min(1, Math.max(0, (km - CLEAR_KM) / (EDGE_KM - CLEAR_KM)));
  return 1 - t * t * (3 - 2 * t); // the same curve as GLSL smoothstep
}

/** How clear a place is at a replay second. */
export function clearnessAt(timeline: Timeline, second: number, place: Place): number {
  const legs = legsOf(timeline);
  const path: { a: Place; b: Place }[] = legs.filter(({ b }) => b.at <= second);
  // The head adds ground only part of the way along a leg that has a length.
  const next = legs[path.length];
  if (next && next.a !== next.b && second > next.a.at)
    path.push({ a: next.a, b: positionAt(timeline, second) });
  return clearness(Math.min(...path.map(({ a, b }) => kmToLeg(place, a, b))));
}
