import { spawnSync } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { describe, expect, it } from "vitest";
import { buildTimeline, type Point } from "../src/domain/replay.js";
import { HOUR, leg } from "./page.js";

const fixture = await readFile(new URL("fixtures/timeline/android.json", import.meta.url), "utf8");
// Imported in the test, so that AC-3 runs whatever becomes of the reader.
const reader = () => import("../src/domain/timeline-file.js");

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
});
