import { kmToLeg, type Place } from "./geo.js";
import { positionAt, type Timeline } from "./replay.js";
import { CLEAR_KM, EDGE_KM } from "./rules.js";

/** How clear ground is at this distance from the path: 1 clear, 0 dark. */
export function clearness(km: number): number {
  const t = Math.min(1, Math.max(0, (km - CLEAR_KM) / (EDGE_KM - CLEAR_KM)));
  return 1 - t * t * (3 - 2 * t); // the same curve as GLSL smoothstep
}

/** How clear a place is at a replay second. */
export function clearnessAt(timeline: Timeline, second: number, place: Place): number {
  const reached = timeline.points.filter((p) => p.at <= second);
  // The head adds ground only part of the way along a leg that is not a jump.
  const next = timeline.points[reached.length];
  const moving = next && !next.jump && second > reached.at(-1)!.at;
  const path: (Place & { jump?: boolean })[] = moving
    ? [...reached, positionAt(timeline, second)]
    : reached;
  const km = Math.min(...path.map((b, i) => kmToLeg(place, b.jump ? b : (path[i - 1] ?? b), b)));
  return clearness(km);
}
