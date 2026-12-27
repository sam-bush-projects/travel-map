import { describe, expect, it } from "vitest";
import { landmarkLitFrom } from "../src/domain/icons.js";
import { buildTimeline, positionAt } from "../src/domain/replay.js";
import { clearnessAt } from "../src/domain/reveal.js";
import { JAPAN_KM, UTAH_KM } from "../src/domain/rules.js";
import { points } from "./path.js";

const KM_NORTH = 1 / 111.2; // degrees of latitude
const near = { lon: -109.75, lat: 38.5 - 10 * KM_NORTH };
const far = { lon: -109.75, lat: 38.5 - 30 * KM_NORTH };
const besideSecondLeg = { lon: -109.6115, lat: 38.7 }; // 1 km west of it
const timeline = buildTimeline({ points, stops: [] });

describe("replay-prototype", () => {
  it("AC-4: clears 10 km from the travelled path and leaves 30 km dark", () => {
    expect(clearnessAt(timeline, 60, near)).toBe(1);
    expect(clearnessAt(timeline, 60, far)).toBe(0);
    expect(clearnessAt(timeline, 0, besideSecondLeg)).toBe(0);
  });

  it("AC-4: clears only as far as the path has travelled", () => {
    const head = positionAt(timeline, 10);
    expect(head.lat).toBeCloseTo(38.5, 5); // still on the first leg
    const behind = { lon: head.lon, lat: head.lat - 10 * KM_NORTH };
    expect(clearnessAt(timeline, 10, behind)).toBe(1);
    expect(clearnessAt(timeline, 10, besideSecondLeg)).toBe(0);
    expect(clearnessAt(timeline, 60, besideSecondLeg)).toBe(1);
  });

  it("AC-4: an earlier moment never clears more than a later one", () => {
    for (const place of [near, far, besideSecondLeg]) {
      const seen = Array.from({ length: 61 }, (_, s) => clearnessAt(timeline, s, place));
      expect(seen).toEqual([...seen].sort((a, b) => a - b));
    }
  });
});

describe("japan-replay", () => {
  /** A place this many km south of the first leg. */
  const south = (km: number) => ({ lon: -109.75, lat: 38.5 - km * KM_NORTH });

  it("AC-2: Japan's distances clear 35 km from the path and leave 70 km dark", () => {
    expect(clearnessAt(timeline, 60, south(35), JAPAN_KM)).toBe(1);
    expect(clearnessAt(timeline, 60, south(70), JAPAN_KM)).toBe(0);
  });

  it("AC-2: Utah's distances leave 30 km dark", () => {
    expect(clearnessAt(timeline, 60, south(30), UTAH_KM)).toBe(0);
    expect(clearnessAt(timeline, 60, south(30))).toBe(0);
  });

  it("AC-2: a landmark 39 km away lights with Japan's distances only", () => {
    expect(landmarkLitFrom(timeline, south(39), JAPAN_KM)).toBeLessThanOrEqual(60);
    expect(landmarkLitFrom(timeline, south(39), UTAH_KM)).toBe(Infinity);
  });
});
