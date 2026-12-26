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
  const head = positionAt(timeline, second);
  const passed: Place[] = timeline.points.filter((p) => p.at < second);
  const path = [...passed, head];
  const km = Math.min(...path.map((b, i) => kmToLeg(place, path[i - 1] ?? b, b)));
  return clearness(km);
}
