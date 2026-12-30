import { spawnSync } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { describe, expect, it } from "vitest";
import { regionFrom } from "../src/domain/regions.js";
import { buildTimeline, type Journey, type Point } from "../src/domain/replay.js";
import { kmToLeg } from "../src/domain/geo.js";
import { STAY_HOURS, STAY_SECONDS } from "../src/domain/rules.js";
import { android, ELSEWHERE, HOME_JAPAN, HOME_UTAH, path, visit } from "./made-up-timeline.js";
import { HOUR, leg } from "./page.js";

const fixture = await readFile(new URL("fixtures/timeline/android.json", import.meta.url), "utf8");
// Imported in the test, so that AC-3 runs whatever becomes of the reader.
const reader = () => import("../src/domain/timeline-file.js");
const travel = () => import("../src/domain/travel.js");
const [utah, japan] = [regionFrom("?region=utah"), regionFrom("?region=japan")];
const at = (iso: string, place: { lon: number; lat: number }) => ({
  time: Date.parse(iso),
  ...place,
});

/**
 * Points or stops without their offsets: an iPhone file writes its paths in UTC, so theirs come
 * from the visits and trips, and one here differs. `worldwide-map` AC-9 covers offsets.
 */
const unzoned = (items: object[]) =>
  items.map((item) => Object.fromEntries(Object.entries(item).filter(([key]) => key !== "offset")));
/** A read file without them. */
const bare = ({ journey, skipped }: { journey: Journey; skipped: number }) => ({
  points: unzoned(journey.points),
  stops: unzoned(journey.stops),
  skipped,
});

/** The message a file is refused with. */
async function refusal(text: string) {
  const { readTimeline } = await reader();
  try {
    readTimeline(text);
  } catch (error) {
    const { message, cause } = error as Error;
    expect(cause, "a cause could quote the file").toBeUndefined();
    return message;
  }
  throw new Error("the file was not refused");
}

const T0 = Date.parse("2019-07-04T08:00:00-06:00");
const rounded = ({ time, lon, lat }: Point) => ({ time, lon: lon.toFixed(5), lat: lat.toFixed(5) });

describe("timeline-import", () => {
  it("AC-1: reads paths, visits and trips in time order, and counts an unreadable entry", async () => {
    const { readTimeline } = await reader();
    const { journey, skipped } = readTimeline(fixture);
    // A half-hour visit where the leg starts, the trip along it, then the path's hourly points.
    const half = { ...leg[0]!, time: HOUR / 2 };
    const want = [leg[0]!, half, half, ...leg.slice(1)].map((p) => ({ ...p, time: T0 + p.time }));
    expect(journey.points.map(rounded)).toEqual(want.map(rounded));
    expect(skipped).toBe(1);
  });

  it("AC-1: reads a file of 300,000 points, and its journey can be replayed", async () => {
    const { readTimeline } = await reader();
    const time = (i: number) => new Date(T0 + i * 60_000).toISOString();
    const semanticSegments = Array.from({ length: 3_000 }, (_, s) => ({
      startTime: time(s * 100),
      endTime: time(s * 100 + 99),
      timelinePath: Array.from({ length: 100 }, (_, i) => ({
        point: `${39 + (i % 50) * 0.01}°, ${-112 + (s % 100) * 0.001}°`,
        time: time(s * 100 + i),
      })),
    }));
    const { journey, skipped } = readTimeline(JSON.stringify({ semanticSegments }));
    expect([journey.points.length, skipped]).toEqual([300_000, 0]);
    expect(buildTimeline(journey).points.at(-1)!.at).toBe(60);
  });

  it("AC-3: git ignores the export's usual file names in any folder, and nothing else here", async () => {
    const names = ["Timeline", "location-history"].flatMap((n) => [`${n}.json`, `${n} (1).json`]);
    const exports = ["", "docs/", "packages/web/test/fixtures/timeline/"].flatMap((folder) =>
      names.map((name) => folder + name),
    );
    const kept = [
      "packages/web/public/data/journey.json",
      "packages/web/test/fixtures/timeline/android.json",
    ];
    // A new repo holding only the root .gitignore, so this also runs in a copy without .git.
    const cwd = await mkdtemp(join(tmpdir(), "timeline-ignore-"));
    await copyFile(new URL("../../../.gitignore", import.meta.url), join(cwd, ".gitignore"));
    const run = (...args: string[]) =>
      spawnSync("git", args, { cwd, env: cleanEnv(), encoding: "utf8" });
    run("init", "-q", "--template=");
    // Only the repo's own rules count, not the person's.
    const git = run("-c", "core.excludesFile=/dev/null", "check-ignore", ...exports, ...kept);
    await rm(cwd, { recursive: true });
    expect(git.stderr).toBe("");
    expect(git.stdout.split("\n").filter(Boolean)).toEqual(exports);
  });

  it("AC-4: keeps only the points inside the region, and counts days inside and in total", async () => {
    const { readTimeline } = await reader();
    const { inRegion } = await travel();
    const file = android(
      path("2019-03-01T10:00:00-07:00", HOME_UTAH),
      path("2019-03-02T10:00:00-07:00", HOME_UTAH),
      path("2019-03-10T10:00:00+09:00", HOME_JAPAN),
      path("2019-03-20T10:00:00Z", ELSEWHERE),
    );
    const { journey } = readTimeline(file);
    const inUtah = inRegion(journey, utah);
    expect(inUtah.journey.points).toEqual(journey.points.filter((p) => p.lon < -100));
    expect(inUtah.journey.points).toHaveLength(6);
    expect([inUtah.days, inUtah.allDays]).toEqual([2, 4]);
    const inJapan = inRegion(journey, japan);
    expect(inJapan.journey.points).toEqual(journey.points.filter((p) => p.lon > 100));
    expect(inJapan.journey.points).toHaveLength(3);
    expect(inJapan.days).toBe(1);
  });

  it("AC-4: cuts at the region's bounds, and gives no points when none are inside", async () => {
    const { inRegion } = await travel();
    const [west, south, east, north] = utah.bounds;
    const middle = { lon: (west + east) / 2, lat: (south + north) / 2 };
    const inside = [
      { ...middle, lon: west + 0.01 },
      { ...middle, lon: east - 0.01 },
      { ...middle, lat: south + 0.01 },
      { ...middle, lat: north - 0.01 },
    ];
    const outside = [
      { ...middle, lon: west - 0.01 },
      { ...middle, lon: east + 0.01 },
      { ...middle, lat: south - 0.01 },
      { ...middle, lat: north + 0.01 },
    ];
    const points = [...inside, ...outside].map((p, i) => ({ ...p, time: T0 + i * 60_000 }));
    expect(inRegion({ points, stops: [] }, utah).journey.points).toEqual(points.slice(0, 4));
    const none = inRegion({ points: points.slice(4), stops: [] }, utah);
    expect([none.journey.points, none.days, none.allDays]).toEqual([[], 0, 1]);
  });

  it("AC-4: a day with points inside and outside counts once in each total", async () => {
    const { inRegion } = await travel();
    const points = [
      at("2019-07-04T08:00:00-06:00", HOME_UTAH),
      at("2019-07-04T09:00:00-06:00", ELSEWHERE),
      at("2019-07-04T10:00:00-06:00", HOME_UTAH),
      at("2019-07-04T11:00:00-06:00", ELSEWHERE),
    ];
    const { days, allDays } = inRegion({ points, stops: [] }, utah);
    expect([days, allDays]).toEqual([1, 1]);
  });

  it("AC-4: a day is a date in the region's time zone, in summer and in winter", async () => {
    const { inRegion } = await travel();
    // Seconds apart, either side of midnight in Denver. In Tokyo both are one afternoon.
    for (const [before, after] of [
      ["2019-07-05T05:59:59Z", "2019-07-05T06:00:00Z"],
      ["2019-01-05T06:59:59Z", "2019-01-05T07:00:00Z"],
    ] as const) {
      const days = (place: typeof HOME_UTAH, region: typeof utah) =>
        inRegion({ points: [at(before, place), at(after, place)], stops: [] }, region).days;
      expect(days(HOME_UTAH, utah), before).toBe(2);
      expect(days(HOME_JAPAN, japan), before).toBe(1);
    }
  });

  it("AC-4: a long gap that ends nearby is shortened like any other", () => {
    // Hourly travel north, a gap with the next point 20 km on, then more hourly travel.
    const run = (gap: number) => {
      const lats = [0, 0.05, 0.1, 0.15, 0.2, 0.38, 0.43, 0.48, 0.53, 0.58];
      const points = lats.map((north, i) => ({
        lon: -112,
        lat: 39.1 + north,
        time: T0 + i * HOUR + (i > 4 ? (gap - 1) * HOUR : 0),
      }));
      const seconds = buildTimeline({ points, stops: [] }).points.map((p) => p.at);
      expect(seconds.at(-1)).toBe(60);
      return seconds[5]! - seconds[4]!;
    };
    for (const gap of [240, STAY_HOURS])
      expect(run(gap), `${gap} hours`).toBeLessThanOrEqual(STAY_SECONDS + 1e-6);
    // A shorter gap is ordinary travel, at the same rate as the other legs.
    expect(run(12)).toBeCloseTo((60 * 12) / 20, 6);
  });

  it("AC-5: refuses non-JSON, older Takeout, an empty export and no travel, each with its own words", async () => {
    const MARKER = "Zyzzyva";
    const kinds = {
      "not JSON": [`${MARKER} {`, `{"semanticSegments": [ ${MARKER}`, ""],
      "older Takeout": [
        JSON.stringify({ locations: [{ latitudeE7: 390000000, note: MARKER }] }),
        JSON.stringify({ timelineObjects: [{ note: MARKER }] }),
      ],
      "an empty export": [android(), "[\n\n]"], // what a phone with no Timeline saved gives
      "no travel": [
        android({ startTime: MARKER, timelinePath: [{ point: MARKER, time: MARKER }] }),
        JSON.stringify({ note: MARKER }),
        JSON.stringify([{ startTime: "2019-07-04T08:00:00Z", note: MARKER }]),
        JSON.stringify(MARKER),
        "null",
        "{}",
      ],
    };
    const messages: string[] = [];
    for (const [kind, texts] of Object.entries(kinds)) {
      const said = new Set<string>();
      for (const text of texts) said.add(await refusal(text));
      expect([...said], `one message for ${kind}`).toHaveLength(1);
      messages.push(...said);
    }
    expect(new Set(messages).size, messages.join(" | ")).toBe(4);
    for (const message of messages) {
      expect(message).not.toMatch(new RegExp(`${MARKER}|semantic|latitude|390000000`, "i"));
      expect(message, "what to do").toMatch(/choose|export|pick|use /i);
    }
    expect(messages[1]).toMatch(/older|takeout/i);
    expect(messages[2]).toMatch(/empty[\s\S]*Your Timeline/); // why, and where to look
    expect(messages[3]).toMatch(/travel/i);
  });
});

const cleaning = () => import("../src/domain/cleaning.js");
/** A point this many minutes after T0, at a latitude and longitude. */
const spot = (minutes: number, lat: number, lon = -112) => ({
  time: T0 + minutes * 60_000,
  lat,
  lon,
});
const kept = async (points: Point[]) =>
  (await cleaning()).withoutErrors({ points, stops: [] }).points;

describe("timeline-import", () => {
  it("AC-7: drops a GPS error, even when errors alternate with good points", async () => {
    const good = [0, 2, 4, 6, 8].map((m) => spot(m, 39.1 + m * 0.001));
    const bad = [1, 3, 5].map((m) => spot(m, 45));
    const by = (a: Point, b: Point) => a.time - b.time;
    expect(await kept([...good, bad[0]!].sort(by))).toEqual(good);
    expect(await kept([...good, ...bad].sort(by))).toEqual(good);
    // 100 km out and back: too fast in 5 minutes each way, but not in 7.
    const trip = (m: number) => [spot(0, 39.1), spot(m, 40), spot(2 * m, 39.1)];
    expect(await kept(trip(5))).toEqual([trip(5)[0], trip(5)[2]]);
    expect(await kept(trip(7))).toEqual(trip(7));
  });

  it("AC-7: keeps flights, journeys and points that share a time and place", async () => {
    const journeys = {
      "a flight there and back": [
        spot(0, 39.1),
        spot(1, 39.1),
        spot(121, 48),
        spot(122, 48),
        spot(242, 39.1),
        spot(243, 39.1),
      ],
      // Fast both ways, but the points on either side are 67 km apart.
      "sides over 50 km apart": [spot(0, 39.1), spot(1, 45), spot(2, 39.7)],
      "one point twice": [spot(0, 39.1), spot(0, 39.1), spot(0, 39.1), spot(1, 39.1)],
      "across the date line": [spot(0, 40, 175), spot(90, 40, -175), spot(180, 40, 175)],
    };
    for (const [name, points] of Object.entries(journeys))
      expect(await kept(points), name).toEqual(points);
  });

  /** Thins the points, and checks that what is left is some of them, near all the others. */
  async function thin(points: Point[], stops: Journey["stops"] = []) {
    const { thinned } = await cleaning();
    const left = thinned({ points, stops }).points;
    let [next, worst] = [0, 0];
    for (const point of points) {
      if (point.time === left[next]?.time) {
        expect(point).toEqual(left[next++]);
      } else worst = Math.max(worst, kmToLeg(point, left[next - 1]!, left[next]!));
    }
    expect(next, "points kept, in order").toBe(left.length);
    expect([left[0], left.at(-1)]).toEqual([points[0], points.at(-1)]);
    expect(worst, "km from the path left to a dropped point").toBeLessThanOrEqual(0.5);
    return left;
  }

  it("AC-8: thins ten years of daily travel to under a fifth, within 0.5 km of it", async () => {
    // Each day: the night at home, a winding road to work, the day there and the road back.
    const road = (minutes: number, i: number) =>
      spot(minutes, 39.1 + i * 0.004, -112 + 0.007 * Math.sin((i / 16) * 2 * Math.PI));
    const steps = Array.from({ length: 16 }, (_, i) => i);
    const points = Array.from({ length: 3_652 }, (_, day) => {
      const t = day * 1440;
      return [
        ...[0, 1, 2, 3, 4, 5, 6].map((h) => road(t + h * 60, 0)),
        ...steps.map((i) => road(t + 420 + i * 1.5, i + 1)),
        ...[9, 10, 11, 12, 13, 14, 15, 16].map((h) => road(t + h * 60, 16 + (h % 2) * 0.1)),
        ...steps.map((i) => road(t + 1020 + i * 1.5, 15 - i)),
        ...[19, 20, 21, 22, 23].map((h) => road(t + h * 60, 0)),
      ];
    }).flat();
    const left = await thin(points);
    expect(left.length).toBeLessThan(points.length / 5);
  });

  it("AC-8: keeps jumps, stays and stops' ends, and makes no new jump or long gap", async () => {
    // A straight road, a point each minute and km, with an 80 km jump and a 5-hour stay.
    const road = Array.from({ length: 300 }, (_, i) =>
      spot(i + (i > 200 ? 300 : 0), 39 + i * 0.009 + (i >= 150 ? 0.72 : 0)),
    );
    const stay = [1, 2, 3, 4, 5].map((h) => ({ ...road[200]!, time: road[200]!.time + h * HOUR }));
    road.splice(201, 0, ...stay);
    const stop = { ...road[40]!, start: road[40]!.time, end: road[60]!.time, label: "" };
    const left = await thin(road, [stop]);
    for (const i of [40, 60, 149, 150, 200, 205]) expect(left, `point ${i}`).toContain(road[i]);
    const long = left.filter((p, i) => i && kmToLeg(left[i - 1]!, p, p) > 50);
    expect(long, "the one jump").toEqual([road[150]]);

    const slow = await thin(Array.from({ length: 200 }, (_, h) => spot(h * 60, 39 + h * 0.006)));
    expect(slow.length).toBeLessThan(40);
    for (let i = 1; i < slow.length; i++)
      expect(slow[i]!.time - slow[i - 1]!.time).toBeLessThan(STAY_HOURS * HOUR);
  });

  it("AC-8: thins 300,000 points in a few seconds", async () => {
    const { thinned } = await cleaning();
    const points = Array.from({ length: 300_000 }, (_, i) =>
      spot(i, 39 + (i % 1000) * 0.002, -112 + 0.02 * Math.sin(i / 20)),
    );
    const start = performance.now();
    const left = thinned({ points, stops: [] }).points;
    expect(performance.now() - start).toBeLessThan(10_000);
    expect(left.length).toBeLessThan(points.length / 5);
  });

  it("AC-8: the page's travel is cleaned, then cut to the region, with its stops, and thinned", async () => {
    const { travelIn } = await travel();
    // A straight road, a point each minute, with a stop on the way and an error in Japan.
    const road = Array.from({ length: 60 }, (_, i) => spot(i, 39 + i * 0.009));
    const error = { ...spot(59.5, 39), ...HOME_JAPAN };
    const stop = { ...road[20]!, start: road[20]!.time, end: road[20]!.time + 4 * HOUR, label: "" };
    const last = spot(60, 39.54);
    const found = travelIn({ points: [...road, error, last], stops: [stop] }, utah);
    expect(found.journey.points).toEqual([road[0], road[20], last]);
    expect(found.journey.stops).toEqual([stop]);
    expect([found.days, found.allDays]).toEqual([1, 1]);
    expect(travelIn({ points: [...road, error, last], stops: [] }, japan).days).toBe(0);
  });

  it("AC-9: a long visit has an icon, near ones share it, and home is labelled", async () => {
    const { readTimeline } = await reader();
    const { withPlaces } = await cleaning();
    const north = (lat: number) => ({ lon: -112, lat });
    const day = (d: number) => `2019-03-0${d}T10:00:00.000Z`;
    const { journey } = readTimeline(
      android(
        visit(day(1), 1, north(39.1)),
        visit(day(2), 5, north(39.3)),
        visit(day(3), 4, north(39.5)),
        visit(day(4), 3, north(39.5045)), // 0.5 km on
        visit(day(5), 3, north(39.5135)), // 1.5 km from the first of them
        visit(day(6), 8, north(39.7), "HOME"),
        visit(day(7), 8, north(39.9)),
        visit(day(8), 1, north(39.9), "WORK"), // too short to name the place
        visit(day(9), 8, north(39.9), "HOME"),
      ),
    );
    expect(journey.stops).toHaveLength(9); // short ones too, until the places are made
    const places = withPlaces(journey);
    expect(places.points).toEqual(journey.points);
    const [, five, four, , apart, home, later] = journey.stops;
    expect(places.stops).toEqual([five, four, apart, home, { ...later, label: "Home" }]);
    expect(home!.label).toBe("Home");
  });

  it("AC-9: takes home and work from the file's spellings, and only in the region", async () => {
    const { readTimeline } = await reader();
    const { inRegion } = await travel();
    const kinds = {
      Home: ["HOME", "INFERRED_HOME", "TYPE_HOME", "Home"],
      Work: ["WORK", "INFERRED_WORK", "Work"],
      "": ["UNKNOWN", "SEARCHED_ADDRESS", "HOME_GOODS_STORE", undefined],
    };
    for (const [label, types] of Object.entries(kinds))
      for (const type of types) {
        const file = android(visit("2019-03-01T10:00:00Z", 1, HOME_UTAH, type));
        expect(readTimeline(file).journey.stops[0]?.label, String(type)).toBe(label);
      }
    const { journey } = readTimeline(
      android(
        visit("2019-03-01T10:00:00Z", 5, HOME_UTAH),
        visit("2019-03-02T10:00:00Z", 5, ELSEWHERE),
        visit("2019-03-03T10:00:00Z", 5, HOME_UTAH, "HOME", 1), // inside another visit
      ),
    );
    expect(inRegion(journey, utah).journey.stops).toEqual([journey.stops[0]]);
    expect(journey.stops).toHaveLength(2);
  });
});

describe("timeline-import", () => {
  it("AC-10: an iPhone file and an Android file of the same travel give equal journeys", async () => {
    const { readTimeline } = await reader();
    const iphone = await readFile(
      new URL("fixtures/timeline/iphone.json", import.meta.url),
      "utf8",
    );
    expect(bare(readTimeline(iphone))).toEqual(bare(readTimeline(fixture)));
  });

  it("AC-10: a path point's time is its minutes after the start, or the entry is unreadable", async () => {
    const { readTimeline } = await reader();
    const start = "2019-07-04T16:00:00.000Z";
    const entry = (startTime: string, ...offsets: unknown[]) => ({
      startTime,
      endTime: "2019-07-04T20:00:00.000Z",
      timelinePath: offsets.map((offset) => ({
        point: "geo:39.100000,-112.000000",
        durationMinutesOffsetFromStartTime: offset,
      })),
    });
    // None (JSON leaves it out), empty, null, other things that Number() would take, and no date at all.
    const odd = [undefined, "", null, "soon", true, [], "Infinity", 1e300];
    const bad = [...odd.map((offset) => entry(start, "1", offset)), entry("sometime", "1")];
    const { journey, skipped } = readTimeline(
      JSON.stringify([entry(start, "0", "90", 150), ...bad]),
    );
    const want = [0, 90, 150].map((minutes) => Date.parse(start) + minutes * 60_000);
    expect(journey.points.map((p) => p.time)).toEqual(want);
    expect(skipped).toBe(bad.length);
  });

  it("AC-10: an iPhone file's visit inside another is left out, and its Home is named", async () => {
    const { readTimeline } = await reader();
    const stay = (level: string, semanticType: string, placeLocation: string) => ({
      startTime: "2019-03-01T10:00:00.000-07:00",
      endTime: "2019-03-01T15:00:00.000-07:00",
      visit: { hierarchyLevel: level, topCandidate: { semanticType, placeLocation } },
    });
    const { journey, skipped } = readTimeline(
      JSON.stringify([
        stay("0", "Home", "geo:39.100000,-112.000000"),
        stay("1", "Unknown", "geo:37.500000,-109.500000"),
      ]),
    );
    const [from, to] = [
      at("2019-03-01T10:00:00-07:00", HOME_UTAH),
      at("2019-03-01T15:00:00-07:00", HOME_UTAH),
    ];
    const offset = -7 * 60;
    expect(journey.points).toEqual([
      { ...from, offset },
      { ...to, offset },
    ]);
    expect(journey.stops).toEqual([
      { ...HOME_UTAH, start: from.time, end: to.time, label: "Home", offset },
    ]);
    expect(skipped).toBe(0);
  });

  it("AC-10: each refusal of a wrong file names the file of an Android phone and of an iPhone", async () => {
    const texts = ["{", JSON.stringify({ timelineObjects: [] }), "{}"];
    for (const text of texts) {
      const message = await refusal(text);
      expect(message).toContain("Timeline.json");
      expect(message).toContain("location-history.json");
    }
  });
});
