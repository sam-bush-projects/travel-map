import { describe, expect, it } from "vitest";
import { kmToLeg, type Place } from "../src/domain/geo.js";
import { isLit, landmarkLitFrom, stopLitFrom } from "../src/domain/icons.js";
import { buildTimeline, positionAt } from "../src/domain/replay.js";

const HOUR = 3_600_000;
const at = (hours: number, lon: number, lat: number) => ({ time: hours * HOUR, lon, lat });
const north = (lon: number, lat: number, km: number) => ({ lon, lat: lat + km / 111.2 });
const built = (...points: ReturnType<typeof at>[]) => buildTimeline({ points, stops: [] });
/** East along latitude 38.5: two legs of 26 km. */
const road = built(at(1, -110, 38.5), at(2, -109.7, 38.5), at(3, -109.4, 38.5));
const stopAt = (hours: number) => ({
  ...at(0, -109.8, 38.5),
  start: hours * HOUR,
  end: (hours + 0.1) * HOUR,
  label: "Made-up stop",
});

/** Lit from this second on, and unlit at every earlier moment. */
function expectLitFrom(litFrom: number) {
  for (const second of [0, litFrom / 2, litFrom - 0.001])
    if (second < litFrom) expect(isLit(litFrom, second), `${second} s`).toBe(false);
  for (const second of [litFrom, 60])
    if (second >= litFrom) expect(isLit(litFrom, second), `${second} s`).toBe(true);
}

describe("replay-prototype", () => {
  it("AC-5: a stop is lit from the moment the path reaches it", () => {
    for (const hours of [1.5, 2, 2.75]) {
      const litFrom = stopLitFrom(road, stopAt(hours));
      expect(positionAt(road, litFrom).time / HOUR).toBeCloseTo(hours, 6);
      expectLitFrom(litFrom);
    }
  });

  it("AC-5: a stop begun before the journey is lit at once, one begun after it never", () => {
    expect(stopLitFrom(road, stopAt(0))).toBe(0);
    expectLitFrom(0);
    expect(stopLitFrom(road, stopAt(4))).toBe(Infinity);
    expectLitFrom(Infinity);
  });

  it("AC-5: a landmark just inside 15 km of the path lights, one just outside never does", () => {
    expect(landmarkLitFrom(road, north(-109.8, 38.5, 14.9))).toBeLessThanOrEqual(60);
    expect(landmarkLitFrom(road, north(-109.8, 38.5, 15.1))).toBe(Infinity);
    expect(landmarkLitFrom(road, north(-110, 38.5, 1))).toBe(0);
  });

  it("AC-5: a landmark lights part-way along a leg, when the head comes within 15 km", () => {
    for (const place of [north(-109.55, 38.5, 0), north(-109.5, 38.5, 9)]) {
      const km = (second: number) => {
        const head: Place = positionAt(road, second);
        return kmToLeg(place, head, head);
      };
      const litFrom = landmarkLitFrom(road, place);
      expect(km(litFrom)).toBeCloseTo(15, 1);
      expect(km(litFrom - 0.1)).toBeGreaterThan(15);
      expectLitFrom(litFrom);
    }
  });

  it("AC-5: a jump lights a landmark only where it lands, not one it flies over", () => {
    const flight = built(
      at(0, -110, 38.2),
      at(1, -109.9, 38.2),
      at(2, -109.9, 39.2),
      at(3, -109.8, 39.2),
    );
    const landed = flight.points[2]!.at;
    expect(landmarkLitFrom(flight, { lon: -109.9, lat: 38.7 })).toBe(Infinity);
    for (const km of [-10, 5]) {
      const litFrom = landmarkLitFrom(flight, north(-109.9, 39.2, km));
      expect(litFrom, `${km} km from the landing`).toBeCloseTo(landed, 6);
      expectLitFrom(litFrom);
    }
  });
});
