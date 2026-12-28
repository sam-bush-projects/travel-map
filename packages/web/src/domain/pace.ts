import type { Place } from "./geo.js";
import type { Region } from "./regions.js";
import { along, apart, buildTimeline, type Journey, type Point, type Timeline } from "./replay.js";
import * as rules from "./rules.js";
import { byQuarterHour } from "./travel.js";

// The timing of a visitor's file: time goes to new ground, and routine days are left out.

const KM_PER_DEGREE = 40_075 / 360;
const SQUARES = 5; // grid squares across the distance that makes ground near
const HOUR_MS = 3_600_000;

export type Paced = Timeline & { trips: number; skipsRoutine: boolean };

/**
 * A piece of a leg, with the path's km at its ends. It `starts` the path afresh when no leg
 * arrives there, and `ends` its leg when it is the last piece.
 */
type Step = Record<"from" | "to" | "day", number> &
  Record<"a" | "b", Point> &
  Record<"fresh" | "starts" | "ends", boolean>;

/**
 * The ground covered so far: the first place, and its path km, in each square of a grid. Later
 * places in a square are left out for speed, so what is near is right to within a square.
 */
function groundSeen(near: number) {
  const size = near / SQUARES;
  const squares = new Map<number, Place & { km: number }>();
  const rowOf = ({ lat }: Place) => Math.floor((lat * KM_PER_DEGREE) / size);
  // A row's squares are as wide as they are high at its own latitude.
  const columnOf = ({ lon }: Place, row: number) =>
    Math.floor(
      (lon * KM_PER_DEGREE * Math.cos((row * size * Math.PI) / KM_PER_DEGREE / 180)) / size,
    );
  const key = (row: number, column: number) => row * 100_000 + column;
  return {
    add(place: Place, km: number) {
      const row = rowOf(place);
      const at = key(row, columnOf(place, row));
      if (!squares.has(at)) squares.set(at, { lon: place.lon, lat: place.lat, km });
    },
    /** Whether the path had been near the place by this path km. */
    near(place: Place, by: number) {
      for (let row = rowOf(place) - SQUARES; row <= rowOf(place) + SQUARES; row++) {
        const middle = columnOf(place, row);
        for (let column = middle - SQUARES; column <= middle + SQUARES; column++) {
          const found = squares.get(key(row, column));
          if (found && found.km < by && apart(place, found) <= near) return true;
        }
      }
      return false;
    },
  };
}

/** The date a time belongs to, as a number of days. A day starts in the small hours. */
function days(timeZone: string) {
  const format = new Intl.DateTimeFormat("en-US", {
    ...{ year: "numeric", month: "numeric", day: "numeric", hour: "numeric" },
    hourCycle: "h23",
    timeZone,
  });
  return byQuarterHour((time) => {
    const parts = Object.fromEntries(format.formatToParts(time).map((p) => [p.type, +p.value]));
    const date = Date.UTC(parts.year!, parts.month! - 1, parts.day) / 86_400_000;
    return parts.hour! < rules.DAY_START_HOUR ? date - 1 : date;
  });
}

/** Whether a gap too long to be a leg was probably driven. */
function isDrive(a: Point, b: Point, km: number): boolean {
  const kmh = km / ((b.time - a.time) / HOUR_MS);
  return km <= rules.DRIVE_KM && kmh >= rules.DRIVE_MIN_KMH && kmh <= rules.DRIVE_MAX_KMH;
}

/** The path in short steps, each new ground or known. A break has none. */
function stepsOf(points: Point[], { distances, timeZone }: Region): Step[] {
  const near = distances.clear * rules.NEAR_PART;
  const recent = near * rules.RECENT_TIMES;
  const [seen, dayOf] = [groundSeen(near), days(timeZone)];
  const steps: Step[] = [];
  let [km, starts] = [0, true];
  for (let i = 1; i < points.length; i++) {
    const [start, end] = [points[i - 1]!, points[i]!];
    const length = apart(start, end);
    if (length > rules.JUMP_KM && !isDrive(start, end, length)) {
      // After a break all the path before it is earlier, however short a way back.
      [km, starts] = [km + recent, true];
      continue;
    }
    if (starts) seen.add(start, km);
    const count = Math.max(1, Math.ceil(length / rules.STEP_KM));
    for (let j = 1, a = start; j <= count; j++) {
      const b = j === count ? end : along(start, end, j / count);
      const [from, to] = [km, km + length / count];
      const fresh = !seen.near(b, to - recent);
      seen.add(b, to);
      steps.push({ a, b, from, to, fresh, day: dayOf(b.time), starts, ends: j === count });
      [a, km, starts] = [b, to, false];
    }
  }
  return steps;
}

/**
 * The steps of the days with enough new ground, each from a little before its first to a little
 * after its last. Every step when no day has enough.
 */
function shownOf(steps: Step[]) {
  const found = new Map<number, { km: number; first: number; last: number }>();
  for (const { day, fresh, from, to } of steps) {
    const made = found.get(day) ?? { km: 0, first: Infinity, last: -Infinity };
    found.set(day, made);
    if (!fresh || to === from) continue;
    made.km += to - from;
    [made.first, made.last] = [Math.min(made.first, from), to];
  }
  const isRoutine = (day: { km: number }) => day.km < rules.ROUTINE_KM;
  const all = [...found.values()].every(isRoutine);
  const shown = steps.map(({ day, from, to }) => {
    const { km, first, last } = found.get(day)!;
    return all || (!isRoutine({ km }) && to > first - rules.LEAD_KM && from < last + rules.LEAD_KM);
  });
  return { shown, skipsRoutine: !all && [...found.values()].some(isRoutine) };
}

/** The timing by days, with each jump made a break: the path waits, then starts again. */
function unpaced(journey: Journey): Timeline["points"] {
  const { points } = buildTimeline(journey);
  return points.flatMap((p, i) => {
    if (!p.jump) return [p];
    const waited = { ...points[i - 1]!, at: p.at, jump: false };
    return [waited, { ...p, jump: false, cut: true }];
  });
}

/** A cleaned journey's replay, with time for new ground, rests and no routine days. */
export function pace(journey: Journey, region: Region): Paced {
  const steps = stepsOf(journey.points, region);
  const { shown, skipsRoutine } = shownOf(steps);
  const weight = ({ from, to, fresh }: Step) => (to - from) * (fresh ? 1 : rules.KNOWN_PACE);
  const total = steps.reduce((sum, step, i) => (shown[i] ? sum + weight(step) : sum), 0);
  const stopsBy = rules.REPLAY_SECONDS;
  // With no ground covered there is nothing to pace.
  if (!total) return { points: unpaced(journey), stopsBy, trips: 1, skipsRoutine: false };
  // Each point, with the weight and the number of rests before it.
  const made: (Point & Record<"sum" | "rests", number> & { cut: boolean })[] = [];
  let [sum, rests] = [0, 0];
  const add = (point: Point, cut = false) => made.push({ ...point, cut, sum, rests });
  /** Ends a trip: its last point again, a rest later. */
  const rest = () => {
    rests++;
    add(made.at(-1)!);
  };
  steps.forEach((step, i) => {
    if (!shown[i]) return;
    const before = made.at(-1);
    if (!before) add(step.a);
    else if (step.starts || !shown[i - 1]) {
      const later = step.a.time - before.time > rules.TRIP_HOURS * HOUR_MS;
      if (later || apart(before, step.a) > rules.TRIP_KM) rest();
      add(step.a, true);
    }
    sum += weight(step);
    // Between the journey's own points, one is needed only where the pace or the showing changes.
    if (step.ends || !shown[i + 1] || steps[i + 1]!.fresh !== step.fresh) add(step.b);
  });
  rest();
  const trips = rests;
  const seconds = Math.min(rules.REST_SECONDS, rules.RESTS_SECONDS / trips);
  const moving = rules.REPLAY_SECONDS - trips * seconds;
  const points = made.map(({ sum, rests, ...point }, i) => {
    const at = (sum / total) * moving + rests * seconds;
    // The end is set, as the sum of the parts may miss it by a hair.
    return { ...point, at: i === made.length - 1 ? rules.REPLAY_SECONDS : at, jump: false };
  });
  return { points, stopsBy, trips, skipsRoutine };
}
