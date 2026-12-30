import { kmToLeg, type Place } from "./geo.js";
import { JUMP_KM, REPLAY_SECONDS, STAY_HOURS, STAY_KM, STAY_SECONDS } from "./rules.js";

/** `offset` is the minutes ahead of UTC of the local time a file wrote. */
export type Point = Place & { time: number; offset?: number | undefined };
export type Stop = Place & {
  start: number;
  end: number;
  label: string;
  offset?: number | undefined;
};
export type Journey = { points: Point[]; stops: Stop[] };
/**
 * The journey's points, each with the replay second at which the path reaches it,
 * and whether the leg arriving there is a jump. There is no leg to a `cut` point: the path stops,
 * and starts again there at the same second. A stay the path never reaches lights at `stopsBy`.
 */
export type Timeline = {
  points: (Point & { at: number; jump: boolean; cut?: boolean })[];
  stopsBy?: number;
};

const ARC = 0.15; // how far a jump bows sideways, as a part of its length
/** The length of a leg, as the replay takes it to tell a stay or a jump. */
export const apart = (a: Place, b: Place) => kmToLeg(a, b, b);
const STAY_MS = STAY_HOURS * 3_600_000; // the shortest stay

/** The points from one index to another, sharing at most `cap` seconds. */
type Span = { from: number; to: number; ms: number; cap: number; stay: boolean };

/** The last of the points after `from` that all stay within STAY_KM of the anchor. */
export function runEnd(points: Point[], anchor: Point, from: number): number {
  let to = from;
  while (to + 1 < points.length && apart(anchor, points[to + 1]!) <= STAY_KM) to++;
  return to;
}

/** A stay, a jump or a long gap is one short span; every other leg is a span of its own. */
function spansOf(points: Point[]): Span[] {
  const spans: Span[] = [];
  for (let from = 0, to: number; from < points.length - 1; from = to) {
    const first = points[from]!;
    const end = runEnd(points, first, from);
    const stay = points[end]!.time - first.time >= STAY_MS;
    // The run may have started just before its stay, so finish it from inside the stay.
    to = stay ? runEnd(points, points[end]!, end) : from + 1;
    const ms = points[to]!.time - first.time;
    // A long gap, a stay included, is shortened even when it ends near where it began, as after
    // days out of region.
    const capped = ms >= STAY_MS || apart(first, points[to]!) > JUMP_KM;
    spans.push({ from, to, ms, stay, cap: capped ? STAY_SECONDS : Infinity });
  }
  return spans;
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** Each span's seconds: one shared rate, except where a cap holds a span back. */
function share(spans: Span[]): number[] | undefined {
  let rate = REPLAY_SECONDS / sum(spans.map((s) => s.ms));
  for (;;) {
    const isOver = (s: Span) => s.ms * rate > s.cap;
    const over = spans.filter(isOver);
    const rest = sum(spans.filter((s) => !isOver(s)).map((s) => s.ms));
    const next = (REPLAY_SECONDS - sum(over.map((s) => s.cap))) / rest;
    if (!(rest > 0 && next > rate)) break;
    rate = next;
  }
  const seconds = spans.map((s) => Math.min(s.ms * rate, s.cap));
  // Undefined when the caps leave the replay short.
  return sum(seconds) > REPLAY_SECONDS - 1e-6 ? seconds : undefined;
}

/** The points, plus one at each end of every stop long enough to be a stay. */
function withStops({ points, stops }: Journey): Point[] {
  const [first, last] = [points[0]!.time, points.at(-1)!.time];
  const stays = stops.filter(
    (s) => s.end - s.start >= STAY_MS && s.start >= first && s.end <= last,
  );
  const at = (time: number, { lon, lat, offset }: Stop) => ({ time, offset, lon, lat });
  // The sort is stable: at a shared time, a stop ends before the points there and starts after.
  return [...stays.map((s) => at(s.end, s)), ...points, ...stays.map((s) => at(s.start, s))].sort(
    (a, b) => a.time - b.time,
  );
}

/** Days with no travel are shortened. Within a span, time is linear. */
export function buildTimeline(journey: Journey): Timeline {
  const points = withStops(journey);
  const last = points.length - 1;
  let spans = spansOf(points);
  // With nothing but stays, jumps and long gaps, the last two take the time that is left.
  let seconds = share(spans) ?? share(spans.map((s) => (s.stay ? s : { ...s, cap: Infinity })));
  if (!seconds) {
    const ms = points[last]!.time - points[0]!.time;
    spans = [{ from: 0, to: last, ms, stay: true, cap: Infinity }];
    seconds = [ms ? REPLAY_SECONDS : 0];
  }
  const at = points.map(() => 0);
  let start = 0;
  spans.forEach(({ from, to, ms }, i) => {
    for (let p = from + 1; p <= to; p++)
      at[p] = start + seconds[i]! * ((points[p]!.time - points[from]!.time) / (ms || 1));
    start += seconds[i]!;
  });
  return {
    points: points.map((p, i) => ({
      ...p,
      at: i && i === last ? REPLAY_SECONDS : Math.min(REPLAY_SECONDS, at[i]!),
      jump: i > 0 && apart(points[i - 1]!, p) > JUMP_KM,
    })),
  };
}

/** The ground legs, one arriving at each point. The start, a landing and a cut have no length. */
export function legsOf({ points }: Timeline) {
  return points.map((b, i) => ({ a: i && !b.jump && !b.cut ? points[i - 1]! : b, b }));
}

/** A part `t` (0 to 1) of the way along the leg a–b. A jump bows into a gentle arc. */
export function along(a: Point, b: Point & { jump?: boolean }, t: number): Point {
  // In this form a value that is the same at both ends stays exactly so, as during a rest.
  const mix = (from: number, to: number) => from + (to - from) * t;
  const bow = b.jump ? ARC * 4 * t * (1 - t) : 0;
  return {
    time: mix(a.time, b.time),
    offset: t < 1 ? a.offset : b.offset,
    lon: mix(a.lon, b.lon) - bow * (b.lat - a.lat),
    lat: mix(a.lat, b.lat) + bow * (b.lon - a.lon),
  };
}

/** Where the path's head is at a replay second, and the journey time there. */
export function positionAt({ points }: Timeline, second: number): Point {
  // The end is always the last point, even when the one before it shares its time.
  let [next, high] = [second < REPLAY_SECONDS ? 1 : points.length, points.length];
  // The first point after the start that is reached no sooner than this: the times only rise.
  while (next < high) {
    const middle = (next + high) >> 1;
    if (points[middle]!.at >= second) high = middle;
    else next = middle + 1;
  }
  const b = points[next] ?? points.at(-1)!;
  const a = points[next - 1] ?? b;
  return along(a, b, Math.min(1, Math.max(0, (second - a.at) / (b.at - a.at || 1))));
}
