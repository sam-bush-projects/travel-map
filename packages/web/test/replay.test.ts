import { describe, expect, it } from "vitest";
import { buildTimeline, positionAt } from "../src/domain/replay.js";

import { points } from "./path.js";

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
});
