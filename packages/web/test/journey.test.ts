import { describe, expect, it } from "vitest";
import { parseJourney } from "../src/domain/journey.js";
import { points } from "./path.js";

const stop = { start: 0, end: 3_600_000, lon: -109.9, lat: 38.5, label: "Camp" };
const good = { points: [...points, { ...points[2]! }], stops: [stop] }; // two equal times
/** The good journey with some points changed, counted from 1. */
const changed = (changes: Record<number, object>) => ({
  ...good,
  points: good.points.map((p, i) => ({ ...p, ...changes[i + 1] })),
});

/** The message the data is refused with. */
function refusal(data: unknown): string {
  try {
    parseJourney(data);
  } catch (error) {
    expect((error as Error).constructor, String(error)).toBe(Error); // not a stray TypeError
    return (error as Error).message;
  }
  throw new Error(`accepted: ${JSON.stringify(data)}`);
}

describe("replay-prototype", () => {
  it("AC-6: loads a good journey unchanged", () => {
    expect(parseJourney(structuredClone(good))).toEqual(good);
  });

  it("AC-6: refuses a bad journey, naming the bad point", () => {
    expect(refusal({ points: [], stops: [] })).toMatch(/no points/i);
    const bad = [
      { time: 0 }, // earlier than the point before
      { lon: 181 },
      { lon: -181 },
      { lat: 91 },
      { lat: -91 },
      { lat: "38.5" },
      { lon: Number.NaN },
      { time: "noon" },
      { time: undefined },
    ];
    for (const change of bad) expect(refusal(changed({ 3: change }))).toMatch(/Point 3\b/);
    expect(refusal({ ...good, points: [points[0], null] })).toMatch(/Point 2\b/);
    expect(refusal({ ...good, stops: [{ ...stop, lat: 91 }] })).toMatch(/Stop 1\b/);
  });

  it("AC-6: names the first of two bad points", () => {
    const message = refusal(changed({ 2: { lat: 91 }, 3: { lon: 181 } }));
    expect(message).toMatch(/Point 2\b/);
    expect(message).not.toMatch(/Point 3\b/);
  });

  it("AC-6: refuses data that is not a journey", () => {
    for (const data of [null, "trip", 5, [], {}, { points: 5, stops: [] }])
      expect(refusal(data)).not.toBe("");
  });
});
