import { describe, expect, it } from "vitest";
import type { View } from "../src/domain/camera.js";
import { kmBetween, mercator, type Place } from "../src/domain/geo.js";
import { pace } from "../src/domain/pace.js";
import { regionFrom } from "../src/domain/regions.js";
import { positionAt, type Point, type Timeline } from "../src/domain/replay.js";
import { ELSEWHERE, HOME_JAPAN, HOME_UTAH, move } from "./made-up-timeline.js";
import { HOUR } from "./page.js";

const rules = () => import("../src/domain/camera.js");
const split = () => import("../src/domain/areas.js");

const WORLD = regionFrom("?region=world");
const EUROPE = { lon: 0, lat: 46 };
const JAPAN = { lon: 131, lat: 33 };
const AUSTRALIA = { lon: 135, lat: -30 };
const AFRICA = { lon: 18.42, lat: -33.92 }; // Cape Town
const AMERICA = { lon: -46.6, lat: -23.5 }; // São Paulo

/** Km east and north of an area's home, where each day's drive starts and ends. */
const ROAD_TRIP = [
  [0, 0],
  [400, 0],
  [400, 400],
  [1000, 400],
  [1000, 900],
] as const;

/** A day's drive from one place to another, in legs of at most 40 km, half an hour each. */
function drive(day: number, from: Place, to: Place): Point[] {
  const legs = Math.ceil(kmBetween(from, to) / 40);
  return Array.from({ length: legs + 1 }, (_, i) => ({
    lon: from.lon + ((to.lon - from.lon) * i) / legs,
    lat: from.lat + ((to.lat - from.lat) * i) / legs,
    time: (day * 24 + 8) * HOUR + (i * HOUR) / 2,
  }));
}

/** Four days on the road, each drive starting where the one before ended. */
function roadTrip(home: Place, firstDay: number) {
  const stops = ROAD_TRIP.map(([east, north]) => move(home, east, north));
  return stops.slice(1).flatMap((to, i) => drive(firstDay + i, stops[i]!, to));
}

const paced = (points: Point[]) => pace({ points, stops: [] }, WORLD);

/** A timeline through the places, at an even rate. */
const through = (places: Place[]): Timeline => ({
  points: places.map((place, i) => {
    const at = (60 * i) / (places.length - 1);
    return { ...place, time: i * HOUR, at, jump: false };
  }),
});

/** The path in its areas, by point order: a new one starts over 300 km from the point before. */
function inAreas(points: Timeline["points"]) {
  const areas = [[points[0]!]];
  points.slice(1).forEach((p, i) => {
    if (kmBetween(points[i]!, p) > 300) areas.push([]);
    areas.at(-1)!.push(p);
  });
  return areas;
}

/** The seconds at which the path changes area. */
const changesOf = (areas: Timeline["points"][]) => areas.slice(1).map((area) => area[0]!.at);

const nearChange = (changes: number[], second: number) =>
  changes.some((change) => Math.abs(second - change) <= 0.5);

/** A view's edges in Mercator units, north being the smaller y. */
function edges([southWest, northEast]: View) {
  const [west, south] = mercator({ lon: southWest[0], lat: southWest[1] });
  const [east, north] = mercator({ lon: northEast[0], lat: northEast[1] });
  return { west, north, east, south };
}
type Box = ReturnType<typeof edges>;

const holds = (v: Box, place: Place) => {
  const [x, y] = mercator(place);
  return x >= v.west - 1e-9 && x <= v.east + 1e-9 && y >= v.north - 1e-9 && y <= v.south + 1e-9;
};
const size = (v: Box) => Math.max(v.east - v.west, v.south - v.north);
/** The farthest any edge moved, as a part of the view's own size. */
const change = (from: Box, to: Box) =>
  Math.max(
    ...(["west", "north", "east", "south"] as const).map((edge) => Math.abs(to[edge] - from[edge])),
  ) / size(from);

/** The view of each frame, worked out as the page does it for the world. */
async function toured(timeline: Timeline) {
  const [{ fitted, tour }, { areasOf }] = await Promise.all([rules(), split()]);
  const view = tour(timeline, fitted(WORLD.distances, ...areasOf(timeline)).clear);
  const at = (second: number) => edges(view(second));
  return { at, frames: Array.from({ length: 3601 }, (_, i) => at(i / 60)) };
}

describe("worldwide-map", () => {
  it("AC-4: holds each area in turn, only that one, and all of the travel at the end", async () => {
    const made = [EUROPE, JAPAN, AUSTRALIA].map((home, i) => roadTrip(home, i * 30));
    const timeline = paced(made.flat());
    const { at, frames } = await toured(timeline);

    const areas = inAreas(timeline.points);
    const changes = changesOf(areas);
    expect(changes).toHaveLength(2);
    const areaAt = (second: number) => changes.filter((change) => change <= second).length;
    /** Neither between two areas nor on the way to the end. */
    const settled = (second: number) => second < 56 && !nearChange(changes, second);

    const wrong: string[] = [];
    frames.forEach((v, i) => {
      const second = i / 60;
      if (!settled(second)) return;
      const area = areaAt(second);
      const path = [...areas[area]!.filter((p) => p.at <= second), positionAt(timeline, second)];
      if (!path.every((p) => holds(v, p))) wrong.push(`${i}: path out of view`);
      if (areas.some((points, other) => other !== area && points.some((p) => holds(v, p))))
        wrong.push(`${i}: another area in view`);
      const before = frames[i - 1];
      if (!before || !settled((i - 1) / 60) || areaAt((i - 1) / 60) !== area) return;
      const [wide, high] = [v.east - v.west, v.south - v.north];
      if (wide < before.east - before.west - 1e-9 || high < before.south - before.north - 1e-9)
        wrong.push(`${i}: narrower`);
      if (change(before, v) > 0.02) wrong.push(`${i}: jumped`);
    });
    expect(wrong.slice(0, 5)).toEqual([]);

    for (const area of [0, 1, 2]) {
      const own = frames.filter((_, i) => settled(i / 60) && areaAt(i / 60) === area);
      expect(size(own[0]!), `area ${area + 1} starts close`).toBeLessThan(size(own.at(-1)!) / 2);
    }
    for (const change of changes) {
      const halfway = size(at(change));
      expect(halfway, "out and across").toBeGreaterThan(size(at(change - 0.5)));
      expect(halfway, "across and in").toBeGreaterThan(size(at(change + 0.5)));
    }

    const end = frames.slice(57 * 60);
    expect(timeline.points.every((p) => holds(end[0]!, p))).toBe(true);
    expect(end.filter((v) => change(end[0]!, v) > 1e-9)).toEqual([]);
  });

  it("AC-5: with 60 short trips on different continents, holds no view under 3 seconds", async () => {
    // Ten trips to and fro between two places, then ten between two others.
    const pairs = [
      [HOME_UTAH, ELSEWHERE],
      [HOME_JAPAN, AUSTRALIA],
      [AFRICA, AMERICA],
      [ELSEWHERE, HOME_JAPAN],
      [AUSTRALIA, HOME_UTAH],
      [AMERICA, ELSEWHERE],
    ];
    const visits = new Map<Place, number>();
    const trips = pairs
      .flatMap((pair) => Array.from({ length: 10 }, (_, i) => pair[i % 2]!))
      .map((place, day) => {
        const visit = visits.get(place) ?? 0;
        visits.set(place, visit + 1);
        const from = move(place, visit * 60, 0); // new ground each time
        return drive(day, from, move(from, 0, 39));
      });
    const timeline = paced(trips.flat());
    const { frames } = await toured(timeline);

    // A move is a run of frames in which the view changes fast. What is left are the stills.
    const stills: number[][] = [[0]];
    for (let i = 1; i < frames.length; i++) {
      const moving = change(frames[i - 1]!, frames[i]!) > 0.01;
      if (moving) stills.push([]);
      else stills.at(-1)!.push(i);
    }
    const held = stills.filter((still) => still.length);
    expect(held.length, "stretches between moves").toBeGreaterThanOrEqual(3);
    expect(
      held.filter((still) => still.length < 3 * 60 - 1).map((s) => [s[0], s.length]),
      "stretches under 3 seconds, as first frame and length",
    ).toEqual([]);
    // A slow move counts as held above, but a move changes the view in every frame.
    const same = (i: number, j: number) => change(frames[i]!, frames[j]!) <= 1e-9;
    const still = [...frames.keys()].slice(1, -1).filter((i) => same(i, i - 1) && same(i, i + 1));
    expect(still.length, "frames with the view unchanged").toBeGreaterThan(2400);
    const runs: number[][] = [[0]];
    for (let i = 1; i < frames.length; i++) {
      if (same(i - 1, i)) runs.at(-1)!.push(i);
      else runs.push([i]);
    }
    expect(
      runs.filter((r) => r.length > 1 && r.length < 3 * 60 - 1).map((r) => [r[0], r.length]),
      "unchanged views under 3 seconds, as first frame and length",
    ).toEqual([]);
    const lost = still.filter((i) => !holds(frames[i]!, positionAt(timeline, i / 60)));
    expect(lost.slice(0, 5), "frames that lose the path's head").toEqual([]);
  });

  it("AC-5: a short stop between two flights doesn't keep the next long trip far away", async () => {
    const first = drive(0, EUROPE, move(EUROPE, 400, 0));
    const stop = drive(10, HOME_UTAH, move(HOME_UTAH, 0, 20));
    const trip = roadTrip(JAPAN, 20);
    const timeline = paced([...first, ...stop, ...trip]);
    const inJapan = timeline.points.filter((p) => kmBetween(p, JAPAN) < 2000);
    const inUtah = timeline.points.filter((p) => kmBetween(p, HOME_UTAH) < 300);
    const start = inJapan[0]!.at;
    expect(start - inUtah[0]!.at, "the stop's time on screen").toBeLessThan(2);
    const { at } = await toured(timeline);

    const second = (start + 56) / 2;
    const view = at(second);
    const spots = inJapan.map(mercator);
    const longer = Math.max(
      ...[0, 1].map((axis) => {
        const values = spots.map((spot) => spot[axis]!);
        return Math.max(...values) - Math.min(...values);
      }),
    );
    expect(holds(view, positionAt(timeline, second))).toBe(true);
    expect(size(view), "close to the long trip").toBeLessThan(1.5 * longer);
    expect([...first, ...stop].filter((p) => holds(view, p))).toEqual([]);
  });

  it.each([
    [500, 20],
    [3000, 40],
  ])("AC-6: with a largest area %i km long, clears %i km", async (long, clear) => {
    const [{ fitted }, { areasOf }] = await Promise.all([rules(), split()]);
    const eastward = (from: Place, km: number) => {
      const legs = Math.ceil(km / 250);
      return Array.from({ length: legs + 1 }, (_, i) => move(from, (km * i) / legs, 0));
    };
    const timeline = through([...eastward(EUROPE, long), ...eastward(HOME_JAPAN, 100)]);
    const areas = areasOf(timeline);
    expect(areas).toHaveLength(2);
    const made = fitted(WORLD.distances, ...areas);
    expect(made.clear).toBeCloseTo(clear, 1);
    expect(made.edge / made.clear).toBeCloseTo(WORLD.distances.edge / WORLD.distances.clear);
    expect(made.landmark / made.clear).toBeCloseTo(
      WORLD.distances.landmark / WORLD.distances.clear,
    );
  });
});
