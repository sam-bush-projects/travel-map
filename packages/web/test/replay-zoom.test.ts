import { describe, expect, it } from "vitest";
import { kmPerUnit, mercator, type Place } from "../src/domain/geo.js";
import { pace } from "../src/domain/pace.js";
import { regionFrom } from "../src/domain/regions.js";
import { positionAt, type Timeline } from "../src/domain/replay.js";
import { JAPAN_KM, UTAH_KM } from "../src/domain/rules.js";
import { HOME_JAPAN, HOME_UTAH } from "./made-up-timeline.js";
import { HOUR } from "./page.js";

const rules = () => import("../src/domain/camera.js");

/** A place this many km east and north of another. */
const move = ({ lon, lat }: Place, east: number, north: number) => ({
  lon: lon + (east * 360) / 40_075 / Math.cos((lat * Math.PI) / 180),
  lat: lat + (north * 360) / 40_075,
});

/** A timeline through the places, at an even rate. */
const through = (places: Place[]): Timeline => ({
  points: places.map((place, i) => {
    const at = (60 * i) / (places.length - 1);
    return { ...place, time: i * HOUR, at, jump: false };
  }),
});

/** Three drives, each longer than the one before. The last starts after a break of 300 km. */
function spreading(home: Place) {
  const drives = [
    [0, 0, 12, 0],
    [12, 0, 12, 70],
    [40, 370, 160, 400],
  ];
  const points = drives.flatMap(([x, y, east, north], day) =>
    Array.from({ length: 11 }, (_, i) => ({
      ...move(home, x! + ((east! - x!) * i) / 10, y! + ((north! - y!) * i) / 10),
      time: day * 72 * HOUR + (i * HOUR) / 3,
    })),
  );
  return { points, stops: [] };
}

/** A view's edges in Mercator units, north being the smaller y. */
function edges([southWest, northEast]: [[number, number], [number, number]]) {
  const [west, south] = mercator({ lon: southWest[0], lat: southWest[1] });
  const [east, north] = mercator({ lon: northEast[0], lat: northEast[1] });
  return { west, north, east, south };
}

describe("replay-zoom", () => {
  it.each([
    ["Utah", "", HOME_UTAH],
    ["Japan", "?region=japan", HOME_JAPAN],
  ])("AC-1: in %s, the view holds the path, only widens and never jumps", async (_, at, home) => {
    const { camera, fitted } = await rules();
    const region = regionFrom(at);
    const timeline = pace(spreading(home), region);
    const { clear } = fitted(region.distances, timeline);
    const view = camera(timeline, clear);
    const frames = Array.from({ length: 3601 }, (_, i) => edges(view(i / 60)));
    const last = frames.at(-1)!;
    const [wide, high] = [last.east - last.west, last.south - last.north];
    const lats = timeline.points.map((p) => p.lat);
    const least = (8 * clear) / kmPerUnit((Math.min(...lats) + Math.max(...lats)) / 2);
    const holds = (v: typeof last, place: Place) => {
      const [x, y] = mercator(place);
      return x >= v.west - 1e-9 && x <= v.east + 1e-9 && y >= v.north - 1e-9 && y <= v.south + 1e-9;
    };
    const wrong: string[] = [];
    frames.forEach((v, i) => {
      const reached = [
        ...timeline.points.filter((p) => p.at <= i / 60),
        positionAt(timeline, i / 60),
      ];
      if (!reached.every((p) => holds(v, p))) wrong.push(`${i}: path out of view`);
      if (Math.min(v.east - v.west, v.south - v.north) < 0.98 * least)
        wrong.push(`${i}: too close`);
      const b = frames[i - 1];
      if (!b) return;
      if (v.east - v.west < b.east - b.west - 1e-9 || v.south - v.north < b.south - b.north - 1e-9)
        wrong.push(`${i}: narrower`);
      const across = Math.max(Math.abs(v.west - b.west), Math.abs(v.east - b.east)) / wide;
      const down = Math.max(Math.abs(v.north - b.north), Math.abs(v.south - b.south)) / high;
      if (Math.max(across, down) > 0.01) wrong.push(`${i}: jumped`);
    });
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(timeline.points.every((p) => holds(last, p))).toBe(true);
    // It did zoom out: the start is far closer than the end.
    expect(frames[0]!.south - frames[0]!.north).toBeLessThan(high / 3);
  });

  it("AC-1: works out a long history's views in a few seconds", async () => {
    const { camera } = await rules();
    const places = Array.from({ length: 300_000 }, (_, i) => move(HOME_UTAH, i % 100, i / 3000));
    const timeline = through(places);
    const started = performance.now();
    const view = camera(timeline, 4);
    for (let frame = 0; frame <= 3600; frame++) view(frame / 60);
    expect(performance.now() - started).toBeLessThan(5000);
  });

  it.each([
    ["50 km north in Utah", UTAH_KM, 0, 50, 2],
    ["50 km east in Utah", UTAH_KM, 50, 0, 2],
    ["5 km in Utah", UTAH_KM, 0, 5, 1],
    ["all of Utah", UTAH_KM, 0, 565, 15],
    ["1,500 km in Japan", JAPAN_KM, 0, 1500, 40],
  ])("AC-2: clears to fit %s", async (_, region, east, north, clear) => {
    const { fitted } = await rules();
    const home = region === UTAH_KM ? { lon: -112, lat: 37 } : HOME_JAPAN;
    const made = fitted(region, through([home, move(home, east, north)]));
    expect(made.clear).toBeCloseTo(clear, 1);
    expect(made.edge / made.clear).toBeCloseTo(region.edge / region.clear);
    expect(made.landmark / made.clear).toBeCloseTo(region.landmark / region.clear);
  });
});
