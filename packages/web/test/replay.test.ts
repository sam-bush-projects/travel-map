import { describe, expect, it } from "vitest";
import { buildTimeline, positionAt, type Timeline } from "../src/domain/replay.js";
import { clearnessAt } from "../src/domain/reveal.js";
import { points } from "./path.js";

const HOUR = 3_600_000;
const STAY = 240 * HOUR; // 10 days
const at = (hours: number, lon: number, lat: number) => ({ time: hours * HOUR, lon, lat });
const built = (points: ReturnType<typeof at>[]) => buildTimeline({ points, stops: [] });
/** A 10-day stay sampled `samples` times, wobbling by about 30 m. */
const stay = (samples: number) =>
  Array.from({ length: samples }, (_, i) => ({
    time: HOUR + (STAY * i) / (samples - 1),
    lon: -109.8,
    lat: 38.5 + (i % 2) * 0.0003,
  }));

/** Every quarter second, and each moment a point is reached. */
const momentsOf = (timeline: Timeline) =>
  [...Array.from({ length: 241 }, (_, i) => i / 4), ...timeline.points.map((p) => p.at)].sort(
    (a, b) => a - b,
  );

describe("replay-prototype", () => {
  it("AC-1: runs from the first point to the last and never goes back in journey time", () => {
    const timeline = buildTimeline({ points, stops: [] });
    expect(positionAt(timeline, 0)).toMatchObject(points[0]!);
    expect(positionAt(timeline, 60)).toMatchObject(points[2]!);
    const times = Array.from({ length: 121 }, (_, i) => positionAt(timeline, i / 2).time);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times[60]).toBeGreaterThan(0);
    expect(times[60]).toBeLessThan(points[2]!.time);
  });

  it("AC-1: starts at the first point when the second shares its time", () => {
    const first = at(0, -109.9, 38.5);
    const timeline = built([first, at(0, -109.8, 38.5), at(1, -109.7, 38.5)]);
    expect(positionAt(timeline, 0)).toMatchObject(first);
  });

  it("AC-2: a 10-day stay takes at most 1 s of the replay", () => {
    for (const samples of [2, 200]) {
      const after = at(242, -109.7, 38.5);
      const timeline = built([at(0, -109.9, 38.5), ...stay(samples), after]);
      const seconds = timeline.points.map((p) => p.at);
      expect(seconds[samples]! - seconds[1]!, `${samples} samples`).toBeLessThanOrEqual(1);
      expect([seconds[0], seconds.at(-1)]).toEqual([0, 60]);
      expect(seconds).toEqual([...seconds].sort((a, b) => a - b));
      expect(positionAt(timeline, 60)).toMatchObject(after);
      const only = built(stay(samples));
      expect(positionAt(only, 0).time).toBe(HOUR);
      expect(positionAt(only, 60).time).toBe(HOUR + STAY);
    }
  });

  it("AC-2: stays keep to 1 s when the only travel is a flight", () => {
    const [home, away] = [at(0, -109.9, 38.2), at(245, -109.9, 38.9)];
    const { points } = built([home, { ...home, time: STAY }, away, at(485, -109.9, 38.9)]);
    const seconds = points.map((p) => p.at);
    expect(seconds[1]).toBeLessThanOrEqual(1);
    expect(seconds[3]! - seconds[2]!).toBeLessThanOrEqual(1.000001);
    expect(seconds[3]).toBe(60);
  });

  it("AC-2: a stay keeps to 1 s amid travel sampled every 200 m", () => {
    // 10 km in 2 hours, with the stay halfway.
    const walk = Array.from({ length: 51 }, (_, i) =>
      at(i / 25 + (i > 25 ? 240 : 0), -109.8 + (i - 25) * 0.0023, 38.5),
    );
    const seconds = built([...walk.slice(0, 25), ...stay(200), ...walk.slice(26)]).points.map(
      (p) => p.at,
    );
    expect(seconds[224]! - seconds[25]!).toBeLessThanOrEqual(1 + 1e-6);
    expect(seconds.at(-1)).toBe(60);
  });

  it("AC-2: a stay is not split by a travel point just before it", () => {
    // 0.49 km west of the stay, which later wobbles 30 m east, past 0.5 km.
    const near = at(0.9, -109.8 - 0.49 / 87.1, 38.5);
    const wobbly = stay(200).map((p, i) => ({
      ...p,
      lat: 38.5,
      lon: i > 100 && i % 2 ? -109.8 + 0.03 / 87.1 : -109.8,
    }));
    const { points } = built([at(0, -109.9, 38.5), near, ...wobbly, at(242, -109.7, 38.5)]);
    expect(points[201]!.at - points[2]!.at).toBeLessThanOrEqual(1 + 1e-6);
  });

  it("AC-2: a 10-day stop with no path points at its ends or inside takes at most 1 s", () => {
    const points = [
      at(0, -109.9, 38.5),
      at(1, -109.8, 38.5),
      at(243, -109.7, 38.5),
      at(244, -109.6, 38.5),
    ];
    const stop = { lon: -109.8, lat: 38.5, start: 2 * HOUR, end: 242 * HOUR, label: "Camp" };
    const timeline = buildTimeline({ points, stops: [stop] });
    const during = Array.from(
      { length: 6001 },
      (_, i) => positionAt(timeline, i / 100).time,
    ).filter((time) => time > stop.start && time < stop.end);
    expect(during.length / 100, "seconds spent in the stop").toBeLessThanOrEqual(1.01);
  });

  it("AC-3: marks a leg over 50 km as a jump, and one just under as travel", () => {
    const north = (km: number) => at(1, -109.7, 38.2 + km / 111.2);
    const jumps = (km: number) => built([at(0, -109.7, 38.2), north(km)]).points.map((p) => p.jump);
    expect(jumps(50.5)).toEqual([false, true]);
    expect(jumps(49.5)).toEqual([false, false]);
  });

  it("AC-3: a jump clears no ground between its ends, only the ends once reached", () => {
    const lone = at(2, -109.9, 38.9); // a jump on each side
    const ends = [at(0, -109.9, 38.2), lone, at(3, -109.2, 38.9)];
    const timeline = built([ends[0]!, at(1, -109.9, 38.25), lone, ends[2]!, at(4, -109.2, 38.85)]);
    const moments = momentsOf(timeline);
    const seen = (lon: number, lat: number) =>
      moments.map((second) => clearnessAt(timeline, second, { lon, lat }));
    expect(Math.max(...seen(-109.9, 38.57)), "midway up the first jump").toBe(0);
    expect(Math.max(...seen(-109.55, 38.9)), "midway along the second").toBe(0);
    for (const end of [...ends, timeline.points[1]!]) {
      const beside = { lon: end.lon, lat: end.lat + 1 / 111.2 };
      const reached = timeline.points.find((p) => p.time === end.time)!.at;
      expect(clearnessAt(timeline, Math.min(60, reached + 0.01), beside)).toBe(1);
      const over = seen(beside.lon, beside.lat);
      expect(over).toEqual([...over].sort((a, b) => a - b));
    }
    expect(clearnessAt(timeline, 0, lone)).toBe(0);
    const [from, to] = [timeline.points[1]!.at, timeline.points[2]!.at];
    const midair = positionAt(timeline, (from + to) / 2);
    expect(Math.max(...seen(midair.lon, midair.lat)), "under the head in mid-jump").toBe(0);
  });

  it("AC-3: a jump between points that share a time clears no ground between them", () => {
    const [south, north] = [at(1, -109.9, 38.2), at(1, -109.9, 38.9)];
    const rest = [south, north, at(2, -109.9, 38.95)];
    for (const points of [rest, [at(0, -109.9, 38.15), ...rest]]) {
      const timeline = built(points);
      const midway = { lon: -109.9, lat: 38.55 };
      const seen = momentsOf(timeline).map((second) => clearnessAt(timeline, second, midway));
      expect(Math.max(...seen), `${points.length} points`).toBe(0);
    }
  });
});
