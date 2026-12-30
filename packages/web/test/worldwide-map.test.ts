import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import type { View } from "../src/domain/camera.js";
import { kmBetween, mercator, type Place } from "../src/domain/geo.js";
import { parseJourney } from "../src/domain/journey.js";
import { pace } from "../src/domain/pace.js";
import { regionFrom } from "../src/domain/regions.js";
import {
  buildTimeline,
  positionAt,
  type Journey,
  type Point,
  type Timeline,
} from "../src/domain/replay.js";
import { readTimeline } from "../src/domain/timeline-file.js";
import { travelIn } from "../src/domain/travel.js";
import {
  acrossThePacific,
  android,
  CALIFORNIA,
  ELSEWHERE,
  FIJI_DRIVE,
  fijiDrive,
  HOME_JAPAN,
  HOME_UTAH,
  move,
  north,
  written,
} from "./made-up-timeline.js";
import { HOUR } from "./page.js";

const rules = () => import("../src/domain/camera.js");
const split = () => import("../src/domain/areas.js");
const clocks = () => import("../src/domain/dates.js");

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

/** A made-up file's travel on a region's map, as the page takes it. */
const taken = (file: string, region = WORLD) => travelIn(readTimeline(file).journey, region);
const paceOf = (file: string) => pace(taken(file).journey, WORLD);

/** The position at every frame of the replay. */
const framesOf = (timeline: Timeline) =>
  Array.from({ length: 3601 }, (_, i) => positionAt(timeline, i / 60));

/** A function from a point to its local date, as the page shows it for this region. */
async function localDates(region = WORLD) {
  const { clockOf } = await clocks();
  const clock = clockOf(region.timeZone);
  return (point: Point) => new Date(clock(point)).toISOString().slice(0, 10);
}

/** The dates shown in all the frames within 200 km of a place. */
async function datesAt(frames: Point[], place: Place) {
  const dateOf = await localDates();
  return [...new Set(frames.filter((p) => kmBetween(p, place) < 200).map(dateOf))];
}

/** Runs a step with the process in this time zone, as a visitor's browser may be. */
async function inZone(zone: string, step: () => Promise<void>) {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    expect(new Date(2019, 2, 2).getTimezoneOffset(), `the zone is ${zone}`).not.toBe(0);
    await step();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

/** The longitude of the copy of a place that is nearest to another longitude. */
const nearest = (lon: number, to: number) => lon + 360 * Math.round((to - lon) / 360);

/** Visits of a day or more in California and then in Japan, with a flight between. */
function flightAndStays() {
  const where = ({ lat, lon }: Place) => ({ latLng: `${lat}°, ${lon}°` });
  const stay = (startTime: string, endTime: string, at: Place) => ({
    startTime,
    endTime,
    visit: { hierarchyLevel: 0, topCandidate: { placeLocation: where(at) } },
  });
  return android(
    stay("2019-02-27T20:00:00-08:00", "2019-02-28T21:00:00-08:00", CALIFORNIA),
    {
      startTime: "2019-02-28T22:00:00-08:00",
      endTime: "2019-03-02T03:00:00+09:00",
      activity: { start: where(CALIFORNIA), end: where(HOME_JAPAN) },
    },
    stay("2019-03-02T05:00:00+09:00", "2019-03-03T07:00:00+09:00", HOME_JAPAN),
  );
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

  it("AC-9: shows Japan's date in Japan and California's in California, on one day in UTC", async () => {
    const frames = framesOf(paceOf(acrossThePacific()));
    expect(await datesAt(frames, CALIFORNIA)).toEqual(["2019-02-28"]);
    expect(await datesAt(frames, HOME_JAPAN)).toEqual(["2019-03-02"]);
  });

  it("AC-9: reads a time with no offset as UTC, whatever zone the visitor is in", async () => {
    const hour = (h: number) => Date.UTC(2019, 2, 2, h);
    const android9 = android(written("2019-03-02T01:00:00", "", north(HOME_JAPAN)));
    const iphone = JSON.stringify([
      {
        startTime: "2019-03-02T01:00:00",
        endTime: "2019-03-02T03:00:00",
        timelinePath: north(HOME_JAPAN).map(({ lat, lon }, i) => ({
          point: `geo:${lat},${lon}`,
          durationMinutesOffsetFromStartTime: String(i * 60),
        })),
      },
    ]);
    // Far ahead of UTC and far behind it.
    for (const zone of ["Pacific/Kiritimati", "Pacific/Pago_Pago"])
      await inZone(zone, async () => {
        for (const file of [android9, iphone]) {
          const times = readTimeline(file).journey.points.map((p) => p.time);
          expect(times, `times read in ${zone}`).toEqual([hour(1), hour(2), hour(3)]);
          const frames = framesOf(paceOf(file));
          expect(await datesAt(frames, HOME_JAPAN), `dates in ${zone}`).toEqual(["2019-03-02"]);
        }
      });
  });

  it("AC-9: takes Z as UTC", async () => {
    await inZone("Pacific/Kiritimati", async () => {
      const file = android(written("2019-03-02T21:00:00", "Z", north(HOME_JAPAN)));
      expect(await datesAt(framesOf(paceOf(file)), HOME_JAPAN)).toEqual(["2019-03-02"]);
    });
  });

  it("AC-9: dates an iPhone path's points by the offset of its entry's start", async () => {
    const file = JSON.stringify([
      {
        startTime: "2019-03-02T00:30:00.000+09:00",
        endTime: "2019-03-02T02:30:00.000+09:00",
        timelinePath: north(HOME_JAPAN).map(({ lat, lon }, i) => ({
          point: `geo:${lat},${lon}`,
          durationMinutesOffsetFromStartTime: String(i * 60),
        })),
      },
    ]);
    expect(await datesAt(framesOf(paceOf(file)), HOME_JAPAN)).toEqual(["2019-03-02"]);
  });

  it("AC-9: dates an iPhone path written in UTC by the visit or trip nearest in time", async () => {
    // iPhones write paths in UTC, and visits and trips with the local offset.
    const path = (startTime: string, home: Place) => ({
      startTime,
      endTime: startTime,
      timelinePath: north(home).map(({ lat, lon }, i) => ({
        point: `geo:${lat},${lon}`,
        durationMinutesOffsetFromStartTime: String(i * 60),
      })),
    });
    const visit = (startTime: string, endTime: string, { lat, lon }: Place) => ({
      startTime,
      endTime,
      visit: { hierarchyLevel: "0", topCandidate: { placeLocation: `geo:${lat},${lon}` } },
    });
    const file = JSON.stringify([
      visit("2019-02-28T18:00:00.000-08:00", "2019-02-28T19:30:00.000-08:00", CALIFORNIA),
      visit("2019-03-02T09:30:00.000+09:00", "2019-03-02T11:00:00.000+09:00", HOME_JAPAN),
      path("2019-03-01T04:00:00.000Z", CALIFORNIA),
      path("2019-03-01T22:00:00.000Z", HOME_JAPAN),
    ]);
    const frames = framesOf(paceOf(file));
    expect(await datesAt(frames, CALIFORNIA)).toEqual(["2019-02-28"]);
    expect(await datesAt(frames, HOME_JAPAN)).toEqual(["2019-03-02"]);
    expect(taken(file)).toMatchObject({ days: 2, allDays: 2 });
  });

  it("AC-9: counts days by their local dates", () => {
    // One date in Japan, over two in UTC.
    const japan = android(
      written("2019-03-02T07:00:00", "+09:00", north(HOME_JAPAN)),
      written("2019-03-02T18:00:00", "+09:00", north(HOME_JAPAN)),
    );
    expect(taken(japan)).toMatchObject({ days: 1, allDays: 1 });
    // Two local dates, over one in UTC.
    expect(taken(acrossThePacific())).toMatchObject({ days: 2, allDays: 2 });
  });

  it("AC-9: starts a day at 4 am by the local clock when it leaves out routine days", () => {
    // Each drive is 5.5 km, too short for a day of its own. They are on one day only when it runs
    // to 4 am in California: midnight falls between them, and so does 4 am in UTC.
    const [evening, night] = [CALIFORNIA, move(CALIFORNIA, 100, 0)];
    const file = android(
      written("2019-02-10T12:00:00", "+00:00", north(ELSEWHERE)),
      written("2019-02-28T18:00:00", "-08:00", north(evening).slice(0, 2)),
      written("2019-03-01T02:00:00", "-08:00", north(night).slice(0, 2)),
    );
    const { points } = paceOf(file);
    for (const place of [evening, night])
      expect(points.some((p) => kmBetween(p, place) < 10)).toBe(true);
  });

  // A guard on what Utah and Japan do now.
  it.each([
    ["utah", HOME_UTAH, ["2019-03-02T09:00:00", "+09:00"], ["2019-03-01T10:00:00", "-07:00"]],
    ["japan", HOME_JAPAN, ["2019-03-01T10:00:00", "-07:00"], ["2019-03-02T12:00:00", "+09:00"]],
  ] as const)("AC-9: counts days on the %s map in its own zone", (id, home, one, other) => {
    const file = android(...[one, other].map(([at, offset]) => written(at, offset, north(home))));
    expect(taken(file, regionFrom(`?region=${id}`))).toMatchObject({ days: 1, allDays: 1 });
  });

  it.each([
    ["utah", HOME_UTAH, "2019-03-02T09:00:00", "+09:00", "2019-03-01"],
    ["japan", HOME_JAPAN, "2019-03-01T10:00:00", "-07:00", "2019-03-02"],
  ] as const)("AC-9: dates the %s map in its own zone", async (id, home, at, offset, date) => {
    const region = regionFrom(`?region=${id}`);
    const file = android(written(at, offset, north(home)));
    const dateOf = await localDates(region);
    const timeline = pace(taken(file, region).journey, region);
    expect([...new Set(framesOf(timeline).map(dateOf))]).toEqual([date]);
  });

  it("AC-9: shows local dates for a file with only a flight and stays", async () => {
    const timeline = paceOf(flightAndStays());
    expect(timeline.trips, "no ground to pace").toBe(1);
    const frames = framesOf(timeline);
    expect(await datesAt(frames, CALIFORNIA)).toEqual(["2019-02-27", "2019-02-28"]);
    expect(await datesAt(frames, HOME_JAPAN)).toEqual(["2019-03-02", "2019-03-03"]);
  });

  it("AC-10: ends on a view across the Pacific, not the Atlantic", async () => {
    const [{ fitted, tour }, { areasOf }] = await Promise.all([rules(), split()]);
    const timeline = paceOf(acrossThePacific());
    const view = tour(timeline, fitted(WORLD.distances, ...areasOf(timeline)).clear);
    const [[west, south], [east, high]] = view(60);
    expect(east - west, "degrees of longitude across").toBeLessThan(180);
    const holdsCopy = ({ lon, lat }: Place) => {
      const x = nearest(lon, (west + east) / 2);
      return x >= west && x <= east && lat >= south && lat <= high;
    };
    for (const place of [...north(CALIFORNIA), ...north(HOME_JAPAN)])
      expect(holdsCopy(place), `${place.lon}, ${place.lat} in view`).toBe(true);
    expect(holdsCopy({ lon: 180, lat: 38 }), "the Pacific in view").toBe(true);
    expect(holdsCopy({ lon: -30, lat: 38 }), "the Atlantic in view").toBe(false);
  });

  it("AC-10: keeps a drive across the date line in Fiji as one unbroken path", async () => {
    const [{ fitted, tour }, { areasOf }] = await Promise.all([rules(), split()]);
    const timeline = paceOf(fijiDrive());
    const { points, trips } = timeline;
    expect(trips).toBe(1);
    expect(points.slice(1).filter((p) => p.cut || p.jump)).toEqual([]);
    const steps = points.slice(1).map((p, i) => Math.abs(p.lon - points[i]!.lon));
    expect(Math.max(...steps), "degrees between points in a row").toBeLessThan(0.5);

    const off = (p: Place) => Math.min(...FIJI_DRIVE.map((real) => kmBetween(p, real)));
    expect(Math.max(...points.map(off)), "km from the drive, points").toBeLessThan(3);
    expect(Math.max(...framesOf(timeline).map(off)), "km from the drive, head").toBeLessThan(3);
    expect(kmBetween(points[0]!, FIJI_DRIVE[0]!)).toBeLessThan(1);
    expect(kmBetween(points.at(-1)!, FIJI_DRIVE.at(-1)!)).toBeLessThan(1);

    const areas = areasOf(timeline);
    expect(areas).toHaveLength(1);
    const { clear } = fitted(WORLD.distances, ...areas);
    expect(clear, "a 25th of 43 km").toBeGreaterThan(1.5);
    expect(clear).toBeLessThan(2);
    const [[west], [east]] = tour(timeline, clear)(60);
    expect(east - west, "degrees of longitude across at the end").toBeLessThan(1);
  });

  it("AC-10: moves a stop with its points", () => {
    const stay = (at: Place, start: string, offset: string) =>
      written(start, offset, Array<Place>(5).fill(at));
    const where = ({ lat, lon }: Place) => ({ latLng: `${lat}°, ${lon}°` });
    const visit = (at: Place, start: string, end: string) => ({
      startTime: start,
      endTime: end,
      visit: { hierarchyLevel: 0, topCandidate: { placeLocation: where(at) } },
    });
    const file = android(
      visit(CALIFORNIA, "2019-02-28T08:00:00-08:00", "2019-02-28T12:00:00-08:00"),
      stay(CALIFORNIA, "2019-02-28T08:00:00", "-08:00"),
      visit(HOME_JAPAN, "2019-03-02T08:00:00+09:00", "2019-03-02T12:00:00+09:00"),
      stay(HOME_JAPAN, "2019-03-02T08:00:00", "+09:00"),
    );
    const { points, stops }: Journey = taken(file).journey;
    expect(stops).toHaveLength(2);
    for (const stop of stops)
      expect(
        points.some((p) => Math.abs(p.lon - stop.lon) < 1e-9 && p.time === stop.start),
        `a point where the stop at ${stop.lon} is`,
      ).toBe(true);
    expect(Math.abs(stops[0]!.lon - stops[1]!.lon), "degrees apart").toBeLessThan(180);
  });

  // A guard: the widest gap is the one across 180°, so nothing is to move.
  it("AC-10: leaves travel in Utah and London where it is", () => {
    const file = android(
      written("2019-03-01T12:00:00", "-07:00", north(HOME_UTAH)),
      written("2019-04-01T12:00:00", "+00:00", north(ELSEWHERE)),
    );
    const { points } = taken(file).journey;
    expect([...new Set(points.map((p) => p.lon))]).toEqual([HOME_UTAH.lon, ELSEWHERE.lon]);
  });

  it("AC-11: the made-up journey visits six continents, and each is held for 3 seconds", async () => {
    const file = new URL("../public/data/world/journey.json", import.meta.url);
    const journey = parseJourney(JSON.parse(await readFile(file, "utf8")));
    const { points } = journey;
    const cities = {
      "San Francisco": { lon: -122.42, lat: 37.77 },
      "Buenos Aires": { lon: -58.38, lat: -34.6 },
      Lisbon: { lon: -9.14, lat: 38.72 },
      "Cape Town": { lon: 18.42, lat: -33.92 },
      Bangkok: { lon: 100.5, lat: 13.75 },
      Sydney: { lon: 151.21, lat: -33.87 },
    };
    const missed = Object.entries(cities).filter(([, at]) =>
      points.every((p) => kmBetween(p, at) > 100),
    );
    expect(missed.map(([name]) => name)).toEqual([]);

    const legs = points.slice(1).map((to, i) => ({ from: points[i]!, to }));
    expect(legs.filter(({ from, to }) => Math.abs(to.lon - from.lon) > 180)).toEqual([]);
    const long = legs.map(({ from, to }) => kmBetween(from, to)).filter((km) => km > 50);
    expect(long, "one flight between each two stretches").toHaveLength(5);
    expect(Math.min(...long), "km of the shortest flight").toBeGreaterThan(300);

    const [{ tour }, { areasOf }] = await Promise.all([rules(), split()]);
    const timeline = buildTimeline(journey);
    const areas = areasOf(timeline);
    expect(areas).toHaveLength(6);
    const view = tour(timeline, WORLD.distances.clear);
    const views = Array.from({ length: 3601 }, (_, i) => edges(view(i / 60)));
    const seconds = areas.map((_, own) => {
      const alone = views.filter((v) =>
        areas.every((area, other) => area.points.some((p) => holds(v, p)) === (other === own)),
      );
      return alone.length / 60;
    });
    expect(Math.min(...seconds), `seconds of each area: ${seconds}`).toBeGreaterThanOrEqual(3);
  });
});
