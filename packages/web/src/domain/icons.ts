import { kmToLeg, type Place } from "./geo.js";
import { along, legsOf, type Stop, type Timeline } from "./replay.js";
import { UTAH_KM, type Distances } from "./rules.js";

// When each icon lights: a replay second, or Infinity for never.

type Node = Timeline["points"][number];
/** The replay second a part `t` of the way from one point to the next. */
const secondAt = (a: Node, b: Node, t: number) => Math.min(b.at, a.at + (b.at - a.at) * t);

/** When the path reaches the stop's start time. */
export function stopLitFrom({ points, stopsBy = Infinity }: Timeline, { start }: Stop): number {
  const next = points.findIndex((p) => p.time >= start);
  const [a, b] = [points[next - 1], points[next]];
  if (!b) return stopsBy;
  return a ? secondAt(a, b, (start - a.time) / (b.time - a.time)) : 0;
}

/** When the path's head first comes near enough to the landmark. */
export function landmarkLitFrom(
  timeline: Timeline,
  place: Place,
  { landmark }: Distances = UTAH_KM,
): number {
  const leg = legsOf(timeline).find(({ a, b }) => kmToLeg(place, a, b) <= landmark);
  if (!leg) return Infinity;
  const { a, b } = leg;
  // The travelled part of a leg only gets nearer, so halve down to the moment of entry.
  let [far, near] = [0, 1];
  for (let i = 0; i < 30; i++) {
    const middle = (far + near) / 2;
    if (kmToLeg(place, a, along(a, b, middle)) <= landmark) near = middle;
    else far = middle;
  }
  return secondAt(a, b, near);
}

export const isLit = (litFrom: number, second: number) => second >= litFrom;
