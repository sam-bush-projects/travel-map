import { describe, expect, it } from "vitest";
import { kmBetween, type Place } from "../src/domain/geo.js";
import { stopLitFrom } from "../src/domain/icons.js";
import { regionFrom } from "../src/domain/regions.js";
import { buildTimeline, legsOf, positionAt } from "../src/domain/replay.js";
import type { Point, Timeline } from "../src/domain/replay.js";
import { travelIn } from "../src/domain/travel.js";
import { HOME_UTAH as HOME } from "./made-up-timeline.js";
import { HOUR } from "./page.js";

const paced = async (points: Point[], search = "?region=utah") =>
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
  legsOf(timeline).some(({ a, b }) => kmBetween(a, b) > 0 && a.time >= from && b.time <= to);

/** How many seconds the path stays at the point it reaches at this journey time. */
function rest({ points }: Timeline, time: number) {
  const at = points.filter((p) => p.time === time).map((p) => p.at);
  return Math.max(...at) - Math.min(...at);
}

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

  it("AC-5: a gap of up to 150 km at 25 to 170 km/h is a drive, and any other is a break", async () => {
    // km, km/h, and whether it is a drive.
    const gaps = [
      [120, 90, 1], [120, 600, 0], [300, 90, 0], [145, 90, 1], [155, 90, 0],
      [60, 30, 1], [60, 20, 0], [60, 160, 1], [60, 180, 0],
    ] as const; // prettier-ignore
    // Each gap on its own day and ground, with 20 km driven before and after it.
    const made = gaps.map(([km, kmh], i) => {
      const a = move(HOME, 60 * i, 0);
      const b = move(a, 0, km);
      const before = drive(Date.UTC(2025, 0, 6 + 2 * i, 16), [move(a, 0, -20), a]);
      const left = before.at(-1)!.time;
      const after = drive(left + (km / kmh) * HOUR, [b, move(b, 0, 20)]);
      return { left, arrived: after[0]!.time, points: [...before, ...after] };
    });
    const timeline = await paced(made.flatMap((gap) => gap.points));
    gaps.forEach(([km, kmh, wanted], i) => {
      const { left, arrived } = made[i]!;
      expect(shown(timeline, left, arrived), `${km} km at ${kmh} km/h clears`).toBe(!!wanted);
    });
    expect(timeline.points.filter((p) => p.jump)).toEqual([]);
  });

  it("AC-5: the hours of a stay at either end don't count as driving time", async () => {
    const away = move(HOME, 0, 120);
    const left = Date.UTC(2025, 0, 6, 20);
    const arrived = left + (120 / 90) * HOUR;
    const hours = [0, 1, 2, 3, 4, 5, 6];
    const points = [
      ...hours.map((h) => ({ time: left - (6 - h) * HOUR, ...HOME })),
      ...hours.map((h) => ({ time: arrived + h * HOUR, ...away })),
    ];
    const stops = [
      { start: left - 6 * HOUR, end: left, ...HOME, label: "Home" },
      { start: arrived, end: arrived + 6 * HOUR, ...away, label: "Away" },
    ];
    const region = regionFrom("?region=utah");
    const { pace } = await import("../src/domain/pace.js");
    const timeline = pace(travelIn({ points, stops }, region).journey, region);
    expect(shown(timeline, left, arrived), "the drive clears ground").toBe(true);
    expect(timeline.points.filter((p) => p.jump)).toEqual([]);
  });

  it("AC-5: nothing is drawn between single points in two towns 60 km apart", async () => {
    const time = Date.UTC(2025, 0, 6);
    const timeline = await paced([
      { time, ...HOME },
      { time: time + 24 * HOUR, ...move(HOME, 0, 60) },
    ]);
    expect(timeline.points.filter((p) => p.jump)).toEqual([]);
    expect(shown(timeline, time, time + 24 * HOUR)).toBe(false);
  });

  it.each([
    [3, 0.35],
    [40, 12 / 40],
  ])("AC-6: each of %i trips ends with a rest of %f seconds", async (count, seconds) => {
    // A week apart, and too far from each other to be joined.
    const trips = Array.from({ length: count }, (_, i) => {
      const from = move(HOME, 60 * i, 0);
      return drive(Date.UTC(2024, 0, 1 + 7 * i, 16), [from, move(from, 0, 20)]);
    });
    const timeline = await paced(trips.flat());
    expect(timeline.trips).toBe(count);
    const ends = trips.map((trip) => trip.at(-1)!.time);
    const rests = ends.map((end) => rest(timeline, end));
    for (const made of rests) expect(made).toBeCloseTo(seconds, 6);
    expect(rests.reduce((sum, made) => sum + made)).toBeLessThanOrEqual(12 + 1e-6);
    expect(positionAt(timeline, 60 - seconds / 2).time, "the last rest").toBe(ends.at(-1));
    const at = timeline.points.map((p) => p.at);
    expect(at).toEqual(sorted(at));
    expect([at[0], at.at(-1)]).toEqual([0, 60]);
  });

  it.each([
    [3, 1, 1],
    [3, 35, 1],
    [7, 1, 2],
    [0, 37, 2],
  ])(
    "AC-6: a part that starts %i km off, %i hours later, makes %i trip(s)",
    async (km, h, trips) => {
      const end = move(HOME, 0, 20);
      const first = drive("2025-05-01T09:00:00-06:00", [HOME, end]);
      const left = first.at(-1)!.time;
      // Two breaks, to a lone far point and back, split the path into two shown parts.
      const next = move(end, 0, km);
      const second = drive(left + h * HOUR, [next, move(next, 0, 40)]);
      const far = { time: left + (h / 2) * HOUR, ...move(end, 400, 0) };
      const timeline = await paced([...first, far, ...second]);
      expect(timeline.trips).toBe(trips);
      expect(rest(timeline, left)).toBeCloseTo(trips === 2 ? 0.35 : 0, 6);
      expect(rest(timeline, second.at(-1)!.time)).toBeCloseTo(0.35, 6);
    },
  );

  it("AC-7: every stay is lit by the end, and none before its date is reached", async () => {
    const [from, end] = [move(HOME, 0, -100), move(HOME, 0, 100)];
    const day = (d: number) => Date.UTC(2025, 5, d, 15);
    /** Short drives to work and back on these days. */
    const routine = (home: Place, days: number[]) =>
      days.flatMap((d) => {
        const work = move(home, 2, 0);
        return [...drive(day(d), [home, work]), ...drive(day(d) + 9 * HOUR, [work, home])];
      });
    const points = [
      ...drive(day(1), [from, HOME]),
      ...routine(HOME, [3, 4, 5]),
      ...drive(day(10), [HOME, end]),
      ...routine(end, [12, 13]),
    ];
    const timeline = await paced(points);
    const stay = (start: number, at: Place) => ({ start, end: start + 4 * HOUR, label: "", ...at });
    const [onShown, onSkipped] = [stay(day(1) + HOUR, from), stay(day(4) + HOUR, HOME)];
    const late = [stay(day(13) + HOUR, end), stay(day(20), end)];
    expect(shown(timeline, onSkipped.start, onSkipped.end)).toBe(false);
    for (const stop of [onShown, onSkipped]) {
      const lit = stopLitFrom(timeline, stop);
      expect(lit).toBeLessThan(60);
      expect(positionAt(timeline, lit + 1e-6).time).toBeGreaterThanOrEqual(stop.start);
    }
    for (const stop of late) expect(stopLitFrom(timeline, stop), "a late stay").toBe(60);
    // A demo's timing is as before: a stay it never reaches stays unlit.
    expect(stopLitFrom(buildTimeline({ points, stops: [] }), late[1]!)).toBe(Infinity);
  });
});
