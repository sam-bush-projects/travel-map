import { spawnSync } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { describe, expect, it } from "vitest";
import { regionFrom } from "../src/domain/regions.js";
import { buildTimeline, type Point } from "../src/domain/replay.js";
import { STAY_HOURS, STAY_SECONDS } from "../src/domain/rules.js";
import { android, ELSEWHERE, HOME_JAPAN, HOME_UTAH, path } from "./made-up-timeline.js";
import { HOUR, leg } from "./page.js";

const fixture = await readFile(new URL("fixtures/timeline/android.json", import.meta.url), "utf8");
// Imported in the test, so that AC-3 runs whatever becomes of the reader.
const reader = () => import("../src/domain/timeline-file.js");
const travel = () => import("../src/domain/travel.js");
const [utah, japan] = [regionFrom(""), regionFrom("?region=japan")];
const at = (iso: string, place: { lon: number; lat: number }) => ({
  time: Date.parse(iso),
  ...place,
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

  it("AC-5: refuses non-JSON, older Takeout and no travel, each with its own words", async () => {
    const MARKER = "Zyzzyva";
    const kinds = {
      "not JSON": [`${MARKER} {`, `{"semanticSegments": [ ${MARKER}`, ""],
      "older Takeout": [
        JSON.stringify({ locations: [{ latitudeE7: 390000000, note: MARKER }] }),
        JSON.stringify({ timelineObjects: [{ note: MARKER }] }),
      ],
      "no travel": [
        android(),
        android({ startTime: MARKER, timelinePath: [{ point: MARKER, time: MARKER }] }),
        JSON.stringify({ note: MARKER }),
        JSON.stringify([{ startTime: "2019-07-04T08:00:00Z", note: MARKER }]),
        JSON.stringify(MARKER),
        "null",
      ],
    };
    const messages: string[] = [];
    for (const [kind, texts] of Object.entries(kinds)) {
      const said = new Set<string>();
      for (const text of texts) said.add(await refusal(text));
      expect([...said], `one message for ${kind}`).toHaveLength(1);
      messages.push(...said);
    }
    expect(new Set(messages).size, messages.join(" | ")).toBe(3);
    for (const message of messages) {
      expect(message).not.toMatch(new RegExp(`${MARKER}|semantic|latitude|390000000`, "i"));
      expect(message, "what to do").toMatch(/choose|export|pick|use /i);
    }
    expect(messages[1]).toMatch(/older|takeout/i);
    expect(messages[2]).toMatch(/travel/i);
  });
});
