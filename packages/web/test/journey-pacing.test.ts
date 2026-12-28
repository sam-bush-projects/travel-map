import { describe, expect, it } from "vitest";
import { kmBetween, type Place } from "../src/domain/geo.js";
import { regionFrom } from "../src/domain/regions.js";
import { legsOf, positionAt, type Point, type Timeline } from "../src/domain/replay.js";
import { HOME_UTAH as HOME } from "./made-up-timeline.js";
import { HOUR } from "./page.js";

const paced = async (points: Point[], search = "") =>
  (await import("../src/domain/pace.js")).pace({ points, stops: [] }, regionFrom(search));

/** A place this many km east and north of another. */
const move = ({ lon, lat }: Place, east: number, north: number) => ({
  lon: lon + (east * 360) / 40_075 / Math.cos((lat * Math.PI) / 180),
  lat: lat + (north * 360) / 40_075,
});

/** A drive at 50 km/h through the places, with a point at least every `step` km. */
function drive(start: string | number, places: Place[], step = 5): Point[] {
  let time = new Date(start).getTime();
  return places.flatMap((b, i) => {
    const a = places[i - 1];
    if (!a) return [{ time, ...b }];
    const [from, km] = [time, kmBetween(a, b)];
    time += (km / 50) * HOUR;
    const parts = Math.ceil(km / step - 0.01);
    return Array.from({ length: parts }, (_, j) => {
      const t = (j + 1) / parts;
      const [lon, lat] = [a.lon + (b.lon - a.lon) * t, a.lat + (b.lat - a.lat) * t];
      return { time: from + (time - from) * t, lon, lat };
    });
  });
}

const sorted = (values: number[]) => [...values].sort((a, b) => a - b);
/** Whether any ground is drawn from the journey's times `from` to `to`. */
const shown = (timeline: Timeline, from: number, to: number) =>
  legsOf(timeline).some(({ a, b }) => a !== b && a.time >= from && b.time <= to);

/**
 * In how many of the 60 seconds the path reaches new ground, by brute force: no path more than
 * 25 km back is within 10 km of it. A jump clears nothing, so its arc doesn't count.
 */
function newSeconds(timeline: Timeline) {
  const seen: (Point & { km: number })[] = [];
  const found = new Set<number>();
  for (let i = 0; i < 3000; i++) {
    const [second, here, before] = [Math.floor(i / 50), positionAt(timeline, i / 50), seen.at(-1)];
    const step = before ? kmBetween(before, here) : 0;
    const km = (before?.km ?? 0) + step;
    const jumping = timeline.points.find((p) => p.at >= i / 50)?.jump;
    if (step > 0.001 && !jumping && !found.has(second))
      if (!seen.some((p) => km - p.km > 25 && kmBetween(p, here) <= 10)) found.add(second);
    seen.push({ ...here, km });
  }
  return { count: found.size, times: seen.map((p) => p.time) };
}

/** Five years of 20 km commutes, and a 105 km trip every third week: one in ten goes somewhere new. */
function fiveYears() {
  const work = move(HOME, 0, 20);
  return Array.from({ length: 5 * 365 }, (_, day) => {
    const morning = Date.UTC(2020, 0, 6, 15) + day * 24 * HOUR; // a Monday
    if (day % 21 === 5) {
      const trip = Math.floor(day / 21);
      const from = { lon: -113, lat: 37.2 + Math.floor(trip / 10) * 0.45 };
      return drive(morning, [from, { ...from, lon: from.lon + 1.2 }], 35);
    }
    if (day % 7 > 4) return [];
    return [...drive(morning, [HOME, work]), ...drive(morning + 9 * HOUR, [work, HOME])];
  }).flat();
}

describe("journey-pacing", () => {
  it("AC-1: five years of commutes and trips show new ground in at least 50 of the 60 seconds", async () => {
    const timeline = await paced(fiveYears());
    const { count, times } = newSeconds(timeline);
    expect(count, "seconds with new ground").toBeGreaterThanOrEqual(50);
    expect(times).toEqual(sorted(times));
    const [at, time] = [timeline.points.map((p) => p.at), timeline.points.map((p) => p.time)];
    expect(at).toEqual(sorted(at));
    expect(time).toEqual(sorted(time));
    expect([at[0], at.at(-1)]).toEqual([0, 60]);
    expect(timeline.skipsRoutine).toBe(true);
  });

  it.each([5, 45])(
    "AC-2: a known km takes 15 percent of a new one, after 15 km shown again (legs up to %i km)",
    async (step) => {
      const [from, east] = [move(HOME, 0, -122), move(HOME, 52, 0)];
      const [first, again] = ["2025-05-01T09:00:00-06:00", "2025-06-01T09:00:00-06:00"];
      const timeline = await paced([
        ...drive(first, [from, HOME], step),
        ...drive(again, [from, HOME, east], step),
      ]);
      /** The replay second at which the path is this far along a drive. */
      const secondAt = (start: string, km: number) => {
        let [low, high] = [0, 60];
        for (let i = 0; i < 40; i++) {
          const middle = (low + high) / 2;
          const passed = positionAt(timeline, middle).time >= Date.parse(start) + (km / 50) * HOUR;
          [low, high] = passed ? [low, middle] : [middle, high];
        }
        return high;
      };
      const rate = (start: string, a: number, b: number) =>
        (secondAt(start, b) - secondAt(start, a)) / (b - a);
      const fresh = rate(first, 20, 100);
      // The new road leaves at km 122. Its ground is new from 10 km on.
      expect(rate(again, 121, 129) / fresh, "known against new").toBeCloseTo(0.15, 2);
      expect(rate(again, 140, 170) / fresh, "the new road").toBeCloseTo(1, 2);

      const start = Date.parse(again);
      const drawn = legsOf(timeline).filter(({ a, b }) => a !== b && a.time >= start);
      const km = (Math.min(...drawn.map(({ a }) => a.time)) - start) / (HOUR / 50);
      expect(km, "where the second drive is picked up: 122 + 10 - 15").toBeGreaterThan(114);
      expect(km).toBeLessThan(120);
      expect(timeline.trips).toBe(2);
    },
  );

  it("AC-2: in Japan a long new road is new to its end, though ground is near from further off", async () => {
    const start = Date.UTC(2025, 4, 1, 0);
    const osaka = { lon: 135.5, lat: 34.7 };
    const { points } = await paced(drive(start, [osaka, move(osaka, 200, 0)]), "?region=japan");
    for (const { at, time } of points)
      expect(at / 60, `at ${time - start} ms`).toBeCloseTo((time - start) / (4 * HOUR), 1);
  });

  it("AC-3: routine days alone are all shown, and the replay lasts 60 seconds", async () => {
    const work = move(HOME, 0, 2);
    const days = Array.from({ length: 10 }, (_, d) => Date.UTC(2025, 5, 2 + d, 14));
    const points = days.flatMap((morning) => [
      ...drive(morning, [HOME, work]),
      ...drive(morning + 9 * HOUR, [work, HOME]),
    ]);
    const timeline = await paced(points);
    for (const morning of days)
      expect(shown(timeline, morning, morning + 10 * HOUR), new Date(morning).toISOString()).toBe(
        true,
      );
    expect([timeline.points[0]!.at, timeline.points.at(-1)!.at]).toEqual([0, 60]);
    expect(positionAt(timeline, 60).time).toBe(points.at(-1)!.time);
    expect(timeline.skipsRoutine).toBe(false);
  });

  // A long drive far off, so that there is always one day to show.
  const long = drive("2025-01-05T10:00:00-07:00", [move(HOME, 0, -150), move(HOME, 0, -100)]);

  it.each([
    [7.5, false],
    [8.5, true],
  ])("AC-3: a day with %f km of new ground is shown: %s", async (km, wanted) => {
    const day = drive("2025-02-05T10:00:00-07:00", [HOME, move(HOME, 0, km)], 2);
    const timeline = await paced([...long, ...day]);
    expect(shown(timeline, day[0]!.time, day.at(-1)!.time)).toBe(wanted);
    expect(timeline.skipsRoutine).toBe(!wanted);
  });

  // Two 5 km drives make a day worth showing only when both fall in it. Clocks change at 2 am.
  it.each([
    ["2025-03-09T04:15:00-06:00", "2025-03-09T08:00:00-06:00", true],
    ["2025-03-09T03:15:00-06:00", "2025-03-09T08:00:00-06:00", false],
    ["2025-11-02T04:15:00-07:00", "2025-11-02T08:00:00-07:00", true],
    ["2025-11-02T03:30:00-07:00", "2025-11-02T08:00:00-07:00", false],
  ])("AC-3: a day starts at 4 am: drives at %s and %s are one day: %s", async (a, b, one) => {
    const half = move(HOME, 0, 5);
    const drives = [drive(a, [HOME, half]), drive(b, [half, move(HOME, 0, 10)])];
    const timeline = await paced([...long, ...drives.flat()]);
    for (const made of drives) expect(shown(timeline, made[0]!.time, made.at(-1)!.time)).toBe(one);
  });

  it("AC-3: a journey of a single point replays at that point", async () => {
    const point = { time: Date.UTC(2025, 0, 1), ...HOME };
    const timeline = await paced([point]);
    for (const second of [0, 30, 60]) expect(positionAt(timeline, second)).toMatchObject(point);
    expect(timeline.skipsRoutine).toBe(false);
  });
});
