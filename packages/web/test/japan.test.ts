import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { kmToLeg, type Place } from "../src/domain/geo.js";
import { parseJourney } from "../src/domain/journey.js";
import { buildTimeline } from "../src/domain/replay.js";

const FILE = new URL("../public/data/japan/journey.json", import.meta.url);
const TOKYO = { lon: 139.767, lat: 35.681 };
const KAGOSHIMA = { lon: 130.541, lat: 31.584 };
const km = (a: Place, b: Place) => kmToLeg(a, b, b);
const RAIL = new URL("../public/data/japan/rail.json", import.meta.url);

// prettier-ignore
const MAIN = {
  Tokyo: [139.767, 35.681], "Shin-Yokohama": [139.617, 35.507], Shizuoka: [138.389, 34.972],
  Nagoya: [136.882, 35.171], Kyoto: [135.759, 34.985], "Shin-Osaka": [135.5, 34.733],
  Himeji: [134.691, 34.827], Aioi: [134.474, 34.818], Okayama: [133.918, 34.666],
  Hiroshima: [132.475, 34.398], "Shin-Yamaguchi": [131.396, 34.093], Hakata: [130.42, 33.59],
  Kumamoto: [130.689, 32.79], Kagoshima: [130.542, 31.584], Takasaki: [139.013, 36.322],
  Niigata: [139.062, 37.912], Nagano: [138.189, 36.643], Kanazawa: [136.648, 36.578],
  Tsuruga: [136.076, 35.645], Fukushima: [140.459, 37.754], Yonezawa: [140.128, 37.909],
  Yamagata: [140.328, 38.248], Shinjo: [140.306, 38.763], Sendai: [140.882, 38.26],
  Morioka: [141.137, 39.702], Omagari: [140.48, 39.463], Akita: [140.129, 39.717],
  "Shin-Aomori": [140.694, 40.827], "Shin-Hakodate": [140.647, 41.905],
};
const NISHI_KYUSHU = { "Takeo-Onsen": [130.023, 33.196], Nagasaki: [129.869, 32.752] };

/** Distance to a drawn line, or Infinity when it is over 2 km (the box check skips far legs). */
function kmToLine(place: Place, line: Place[]): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    if (Math.min(a.lon, b.lon) > place.lon + 0.03 || Math.max(a.lon, b.lon) < place.lon - 0.03)
      continue;
    if (Math.min(a.lat, b.lat) > place.lat + 0.03 || Math.max(a.lat, b.lat) < place.lat - 0.03)
      continue;
    const d = kmToLeg(place, a, b);
    if (d <= 2 && d < best) best = d;
  }
  return best;
}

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

  it("AC-4: the drawn Shinkansen lines reach every station and have no holes", async () => {
    const rail = JSON.parse(await readFile(RAIL, "utf8")) as {
      features: { geometry: { coordinates: [number, number][][] } }[];
    };
    const lines = rail.features[0]!.geometry.coordinates.map((line) =>
      line.map(([lon, lat]) => ({ lon, lat })),
    );
    const ends = lines.map((line) => [line[0]!, line.at(-1)!]);

    // Pieces are joined when an end of one is at most 1 km from the other.
    const parent = lines.map((_, i) => i);
    const group = (i: number): number => (parent[i] === i ? i : (parent[i] = group(parent[i]!)));
    ends.forEach((pair, i) => {
      lines.forEach((line, j) => {
        if (group(i) !== group(j) && pair.some((end) => kmToLine(end, line) <= 1))
          parent[group(i)] = group(j);
      });
    });

    // Each station's group is that of the nearest piece within 2 km.
    const locate = (stations: Record<string, number[]>) =>
      Object.entries(stations).map(([name, [lon, lat]]) => {
        const distances = lines.map((line) => kmToLine({ lon: lon!, lat: lat! }, line));
        const nearest = Math.min(...distances);
        const found = nearest <= 2 ? group(distances.indexOf(nearest)) : undefined;
        return { name, group: found };
      });
    const main = locate(MAIN);
    const branch = locate(NISHI_KYUSHU);
    const off = [...main, ...branch].filter((s) => s.group === undefined).map((s) => s.name);
    expect.soft(off, "stations over 2 km from the drawn rail").toEqual([]);

    // For each group, its shortest end-to-end gap to another group.
    const all = ends.flatMap((pair, i) => pair.map((end) => ({ end, group: group(i) })));
    const groups = [...new Set(all.map((e) => e.group))];
    const at = ({ lon, lat }: Place) => `${lon},${lat}`;
    const holes = groups.map((g) => {
      let gap = { km: Infinity, text: "" };
      for (const a of all.filter((e) => e.group === g))
        for (const b of all.filter((e) => e.group !== g)) {
          const d = km(a.end, b.end);
          if (d < gap.km) gap = { km: d, text: `${at(a.end)} to ${at(b.end)}` };
        }
      return `${gap.text} (${gap.km.toFixed(1)} km)`;
    });
    expect.soft(groups.length, `unbroken groups; holes:\n${holes.join("\n")}`).toBe(2);

    // Tokyo's group is the main network, Nagasaki's the separate line.
    const [mainGroup, branchGroup] = [main[0]!.group, branch[1]!.group];
    expect.soft(branchGroup, "Nishi-Kyushu is a separate line").not.toBe(mainGroup);
    const misplaced = [
      ...main.filter((s) => s.group !== mainGroup),
      ...branch.filter((s) => s.group !== branchGroup),
    ].map((s) => s.name);
    expect.soft(misplaced, "stations cut off from their line").toEqual([]);
  });
});
