import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { kmToLeg, type Place } from "../src/domain/geo.js";
import { parseJourney } from "../src/domain/journey.js";
import { buildTimeline } from "../src/domain/replay.js";

const FILE = new URL("../public/data/japan/journey.json", import.meta.url);
const TOKYO = { lon: 139.767, lat: 35.681 };
const KAGOSHIMA = { lon: 130.541, lat: 31.584 };
const km = (a: Place, b: Place) => kmToLeg(a, b, b);

describe("japan-replay", () => {
  it("AC-3: the committed journey is accepted, jumps only for the flight and stays in Japan", async () => {
    const journey = parseJourney(JSON.parse(await readFile(FILE, "utf8")));
    const { points } = buildTimeline(journey);
    const jumps = points.flatMap((to, i) => (to.jump ? [{ from: points[i - 1]!, to }] : []));
    expect(jumps).toHaveLength(1);
    expect(km(jumps[0]!.from, TOKYO), "the flight leaves Tokyo").toBeLessThan(30);
    expect(km(jumps[0]!.to, KAGOSHIMA), "the flight lands at Kagoshima").toBeLessThan(30);
    const outside = journey.points.filter(
      ({ lon, lat }) => !(lon >= 128.6 && lon <= 146 && lat >= 30.9 && lat <= 45.6),
    );
    expect(outside).toEqual([]);
  });
});
