import { fromMercator, kmPerUnit, mercator, type Place } from "./geo.js";
import { positionAt, type Timeline } from "./replay.js";
import * as rules from "./rules.js";

// The view that follows a visitor's own travel, and the clearing that fits how far it spreads.

/** A view's south-west and north-east corners, as longitude and latitude. */
export type View = [[number, number], [number, number]];
/** West, north, east and south edges, in Mercator units. */
type Box = [number, number, number, number];

const emptyBox = (): Box => [Infinity, Infinity, -Infinity, -Infinity];

function grow(box: Box, place: Place) {
  const [x, y] = mercator(place);
  box[0] = Math.min(box[0], x);
  box[1] = Math.min(box[1], y);
  box[2] = Math.max(box[2], x);
  box[3] = Math.max(box[3], y);
}

/** The box round the whole travel, and the km in a Mercator unit at its middle latitude. */
function areaOf({ points }: Timeline) {
  const box = emptyBox();
  let [south, north] = [Infinity, -Infinity];
  for (const point of points) {
    grow(box, point);
    [south, north] = [Math.min(south, point.lat), Math.max(north, point.lat)];
  }
  return { box, kmUnit: kmPerUnit((south + north) / 2) };
}

/** The region's distances, made smaller to fit travel that stays in a small part of it. */
export function fitted(region: rules.Distances, timeline: Timeline): rules.Distances {
  const { box, kmUnit } = areaOf(timeline);
  const longer = Math.max(box[2] - box[0], box[3] - box[1]) * kmUnit;
  const clear = Math.min(region.clear, Math.max(rules.LEAST_CLEAR_KM, longer * rules.SPREAD_PART));
  const part = clear / region.clear;
  return { clear, edge: region.edge * part, landmark: region.landmark * part };
}

/**
 * The view at each replay second: all the path so far and a little of what comes next. It is the
 * average of a box that only grows, so it eases and never narrows.
 */
export function camera(timeline: Timeline, clearKm: number): (second: number) => View {
  const { points } = timeline;
  const { kmUnit } = areaOf(timeline);
  const margin = (rules.VIEW_MARGIN * clearKm) / kmUnit;
  const least = (rules.VIEW_TIMES * clearKm) / kmUnit;
  const ahead = (rules.VIEW_STEPS * rules.VIEW_SECONDS) / rules.REPLAY_SECONDS;

  // Running sums of the box at each step's end, so that any average takes two look-ups.
  const sums: Box[] = [[0, 0, 0, 0]];
  const box = emptyBox();
  for (let step = 0, next = 0; step <= rules.VIEW_STEPS + ahead; step++) {
    const end = Math.min(
      rules.REPLAY_SECONDS,
      ((step + 1) * rules.REPLAY_SECONDS) / rules.VIEW_STEPS,
    );
    while (next < points.length && points[next]!.at <= end) grow(box, points[next++]!);
    grow(box, positionAt(timeline, end));
    sums.push(box.map((edge, i) => sums[step]![i]! + edge) as Box);
  }
  const sumTo = (step: number, i: number) => {
    const whole = Math.floor(step);
    const [a, b] = [sums[whole]![i]!, sums[whole + 1]![i]!];
    return a + (b - a) * (step - whole);
  };

  return (second) => {
    const from = (second / rules.REPLAY_SECONDS) * rules.VIEW_STEPS;
    const edge = (i: number) => (sumTo(from + ahead, i) - sumTo(from, i)) / ahead;
    const [west, north, east, south] = [edge(0), edge(1), edge(2), edge(3)];
    const [x, y] = [(west + east) / 2, (north + south) / 2];
    const wide = Math.max(least, east - west + 2 * margin) / 2;
    const high = Math.max(least, south - north + 2 * margin) / 2;
    return [fromMercator(x - wide, y + high), fromMercator(x + wide, y - high)];
  };
}
