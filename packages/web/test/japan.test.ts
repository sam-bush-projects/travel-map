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
const ROADS = new URL("../public/data/japan/roads.json", import.meta.url);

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

// City centres, up to about 5 km from their nearest motorway.
// prettier-ignore
const CITIES = {
  Tokyo: [139.767, 35.681], Aomori: [140.74, 40.82], Sendai: [140.87, 38.27],
  Niigata: [139.04, 37.9], Nagoya: [136.88, 35.17], Kanazawa: [136.65, 36.56],
  Osaka: [135.5, 34.69], Hiroshima: [132.46, 34.39], Takamatsu: [134.05, 34.34],
  Kochi: [133.53, 33.56], Fukuoka: [130.4, 33.59], Nagasaki: [129.87, 32.75],
  Kagoshima: [130.55, 31.59],
};
const HOKKAIDO = { Sapporo: [141.35, 43.06], Asahikawa: [142.37, 43.77] };

/** Distance to a drawn line, or Infinity when it is over `max` km (the box check skips far legs). */
function kmToLine(place: Place, line: Place[], max = 2): number {
  const margin = max / 66; // degrees; at Japan's latitudes, always more than `max` km
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    if (Math.min(a.lon, b.lon) > place.lon + margin || Math.max(a.lon, b.lon) < place.lon - margin)
      continue;
    if (Math.min(a.lat, b.lat) > place.lat + margin || Math.max(a.lat, b.lat) < place.lat - margin)
      continue;
    const d = kmToLeg(place, a, b);
    if (d <= max && d < best) best = d;
  }
  return best;
}

/** The lines of a data file's features, all of them or one class. */
async function linesOf(file: URL, kind?: string): Promise<Place[][]> {
  const { features } = JSON.parse(await readFile(file, "utf8")) as {
    features: {
      properties: { class?: string };
      geometry: { coordinates: [number, number][][] };
    }[];
  };
  return features
    .filter(({ properties }) => kind === undefined || properties.class === kind)
    .flatMap(({ geometry }) => geometry.coordinates)
    .map((line) => line.map(([lon, lat]) => ({ lon, lat })));
}

/** Joins pieces when an end of one is at most 1 km from the other. Gives each piece's group. */
function joined(lines: Place[][]): (i: number) => number {
  const parent = lines.map((_, i) => i);
  const group = (i: number): number => (parent[i] === i ? i : (parent[i] = group(parent[i]!)));
  lines.forEach((piece, i) => {
    const ends = [piece[0]!, piece.at(-1)!];
    lines.forEach((line, j) => {
      if (group(i) !== group(j) && ends.some((end) => kmToLine(end, line, 1) <= 1))
        parent[group(i)] = group(j);
    });
  });
  return group;
}

/** Each place's group is that of the nearest piece within `max` km. */
function locate(
  places: Record<string, number[]>,
  lines: Place[][],
  group: (i: number) => number,
  max: number,
) {
  return Object.entries(places).map(([name, [lon, lat]]) => {
    const distances = lines.map((line) => kmToLine({ lon: lon!, lat: lat! }, line, max));
    const nearest = Math.min(...distances);
    return { name, group: nearest <= max ? group(distances.indexOf(nearest)) : undefined };
  });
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
    const lines = await linesOf(RAIL);
    const ends = lines.map((line) => [line[0]!, line.at(-1)!]);
    const group = joined(lines);
    const main = locate(MAIN, lines, group, 2);
    const branch = locate(NISHI_KYUSHU, lines, group, 2);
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

  it("AC-4: the drawn motorways join up between cities", async () => {
    const lines = await linesOf(ROADS, "motorway");
    const group = joined(lines);
    // No motorway crosses to Hokkaido, so its cities are checked on their own.
    for (const cities of [CITIES, HOKKAIDO]) {
      const found = locate(cities, lines, group, 8);
      const off = found.filter((c) => c.group === undefined).map((c) => c.name);
      expect.soft(off, "cities over 8 km from a drawn motorway").toEqual([]);
      const [first, ...rest] = found;
      const cut = rest.filter((c) => c.group !== first!.group).map((c) => c.name);
      expect.soft(cut, `cities cut off from ${first!.name}`).toEqual([]);
    }
  });
});
