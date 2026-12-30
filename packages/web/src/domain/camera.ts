import { areasOf } from "./areas.js";
import { fromMercator, kmPerUnit, mercator, type Place } from "./geo.js";
import { positionAt, type Timeline } from "./replay.js";
import * as rules from "./rules.js";

// The view that follows the travel, and the clearing that fits how far it spreads.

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

/** The region's distances, made smaller to fit travel whose areas are each small. */
export function fitted(region: rules.Distances, ...areas: Timeline[]): rules.Distances {
  const longer = areas.reduce((longest, area) => {
    const { box, kmUnit } = areaOf(area);
    return Math.max(longest, Math.max(box[2] - box[0], box[3] - box[1]) * kmUnit);
  }, 0);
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

// The world's view: close to each area in turn, then all the travel.

/** From `start`, the screen has one view: an area's own `camera()`, or a still one. */
type Scene = { start: number; view: (second: number) => View };

/**
 * An area with time for it has a scene of its own. A shorter one shares a still view with those
 * after it, so no view is held too briefly. The last scene is all the travel.
 */
function scenesOf(timeline: Timeline, clearKm: number): Scene[] {
  const areas = areasOf(timeline);
  // An area's time on screen ends halfway through the leg to the next one.
  const ends = areas.map(({ points }, i) => {
    const next = areas[i + 1]?.points[0];
    return next ? (points.at(-1)!.at + next.at) / 2 : rules.REPLAY_SECONDS;
  });
  const still = (points: Timeline["points"]) => {
    const view = camera({ points }, clearKm)(rules.REPLAY_SECONDS);
    return () => view;
  };
  const least = rules.HOLD_SECONDS + rules.MOVE_SECONDS;
  const endAt = rules.REPLAY_SECONDS - rules.END_SECONDS - rules.MOVE_SECONDS / 2;

  const scenes: Scene[] = [];
  let start = 0;
  for (let i = 0; i < areas.length && endAt - start >= least;) {
    let until = Math.min(ends[i]!, endAt);
    if (until - start >= least) {
      scenes.push({ start, view: camera(areas[i]!, clearKm) });
      i++;
    } else {
      // Shared until the shortest scene is over, and on to the end of the area then on screen,
      // unless that area has time left for a close scene of its own.
      let last = i;
      while (ends[last]! <= start + least) last++;
      until = Math.min(ends[last]!, endAt);
      const own = until - (start + least) >= least;
      if (own) until = start + least;
      const points = areas.slice(i, last + 1).flatMap((area) => area.points);
      scenes.push({ start, view: still(points) });
      i = own ? last : last + 1;
    }
    start = until;
  }
  return [...scenes, { start, view: still(timeline.points) }];
}

/** A view's middle, its longer side, and its width and height as parts of that, in Mercator units. */
function frameOf([[west, south], [east, north]]: View) {
  const [left, bottom] = mercator({ lon: west, lat: south });
  const [right, top] = mercator({ lon: east, lat: north });
  const [wide, high] = [right - left, bottom - top];
  const side = Math.max(wide, high);
  return {
    x: (left + right) / 2,
    y: (top + bottom) / 2,
    side,
    wide: wide / side,
    high: high / side,
  };
}

/**
 * The view a part `t` (0 to 1) of the way from one view to another: out, across and in, by van
 * Wijk and Nuij's smooth zoom and pan.
 */
function between(from: View, to: View, t: number): View {
  if (t <= 0) return from;
  const [a, b] = [frameOf(from), frameOf(to)];
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const apart = Math.hypot(dx, dy);
  const rho = Math.SQRT2;
  let part = t; // of the way across
  let side = a.side * (b.side / a.side) ** t; // with the same middle, a pure zoom
  if (apart > 1e-6 * Math.min(a.side, b.side)) {
    const slope = (end: number, sign: number) =>
      (b.side ** 2 - a.side ** 2 + sign * rho ** 4 * apart ** 2) / (2 * end * rho ** 2 * apart);
    const r0 = -Math.asinh(slope(a.side, 1));
    const r = r0 + t * (-Math.asinh(slope(b.side, -1)) - r0);
    part = (a.side / (rho ** 2 * apart)) * (Math.cosh(r0) * Math.tanh(r) - Math.sinh(r0));
    side = (a.side * Math.cosh(r0)) / Math.cosh(r);
  }
  const [x, y] = [a.x + part * dx, a.y + part * dy];
  const wide = (side * (a.wide + (b.wide - a.wide) * t)) / 2;
  const high = (side * (a.high + (b.high - a.high) * t)) / 2;
  return [fromMercator(x - wide, y + high), fromMercator(x + wide, y - high)];
}

/** The view at each replay second on the world map, moving from one scene to the next. */
export function tour(timeline: Timeline, clearKm: number): (second: number) => View {
  const scenes = scenesOf(timeline, clearKm);
  const half = rules.MOVE_SECONDS / 2;
  return (second) => {
    let i = 0;
    while (i + 1 < scenes.length && second >= scenes[i + 1]!.start - half) i++;
    const { start, view } = scenes[i]!;
    if (i === 0 || second >= start + half) return view(second);
    // A move, between the views as they are when it starts and ends.
    const t = (second - (start - half)) / rules.MOVE_SECONDS;
    return between(scenes[i - 1]!.view(start - half), view(start + half), t * t * (3 - 2 * t));
  };
}
