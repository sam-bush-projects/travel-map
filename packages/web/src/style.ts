import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";
import type { Region } from "./domain/regions.js";
import { WORLD_TILES } from "./world.js";

const WATER = "#9fd3ea";
const LAND = "#f3f1ec";
// The device's own fonts, so no glyphs are fetched.
export const FONT = ["system-ui", "sans-serif"];

/** A road class as a casing under a fill. Highways are yellow. */
function road(kind: string, width: number, highway: boolean, minzoom = 0): LayerSpecification[] {
  const wide = (k: number): ExpressionSpecification => {
    return ["interpolate", ["exponential", 1.4], ["zoom"], 5, width * k, 11, width * 3 * k];
  };
  const base = {
    type: "line",
    source: "roads",
    filter: ["==", ["get", "class"], kind] as ExpressionSpecification,
    minzoom,
  } as const;
  const [casing, fill] = highway ? ["#e0a53a", "#fbd574"] : ["#c9cdd2", "#ffffff"];
  return [
    { ...base, id: `${kind}-case`, paint: { "line-color": casing, "line-width": wide(1.7) } },
    { ...base, id: kind, paint: { "line-color": fill, "line-width": wide(1) } },
  ];
}

/** The land, and the line around it: one state, or an island country's prefectures. */
function land(sea: boolean): { ground: LayerSpecification[]; border: LayerSpecification } {
  const line = { id: "state", type: "line", source: "state" } as const;
  const colour = "#9aa0a6";
  if (!sea)
    return {
      ground: [{ id: "ground", type: "background", paint: { "background-color": LAND } }],
      border: {
        ...line,
        paint: { "line-color": colour, "line-width": 1.2, "line-dasharray": [4, 2] },
      },
    };
  return {
    ground: [
      { id: "sea", type: "background", paint: { "background-color": WATER } },
      { id: "ground", type: "fill", source: "state", paint: { "fill-color": LAND } },
    ],
    border: {
      ...line,
      filter: ["==", ["get", "kind"], "prefecture"], // neighbouring countries have no borders
      paint: {
        "line-color": colour,
        "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.4, 7, 1],
      },
    },
  };
}

/** The main roads. A whole country shows only two kinds, thinner, the lesser one closer in. */
function roads(country: boolean): LayerSpecification[] {
  if (country) return [...road("trunk", 0.7, false, 6), ...road("motorway", 0.9, true)];
  return [
    ...road("secondary", 0.5, false, 6.5),
    ...road("primary", 0.9, false),
    ...road("trunk", 1.4, true),
    ...road("motorway", 1.9, true),
  ];
}

/** The layers that draw no file, or one of these. */
function withSources(files: string[], layers: LayerSpecification[]): LayerSpecification[] {
  return layers.filter((layer) => !("source" in layer) || files.includes(String(layer.source)));
}

/** The light street-map look, from the region's files at `data`. */
export function baseStyle(data: string, region: Region): StyleSpecification {
  const files = region.files.filter((name) => name !== "landmarks"); // drawn as icons
  const { ground, border } = land(region.sea);
  // The populations that get the smallest and the largest names.
  const [small, large] = region.sea ? [60_000, 3_000_000] : [2000, 200_000];
  return {
    version: 8,
    sources: Object.fromEntries(
      files.map((name) => [name, { type: "geojson" as const, data: `${data}${name}.json` }]),
    ),
    layers: withSources(files, [
      ...ground,
      {
        id: "parks",
        type: "fill",
        source: "parks",
        paint: { "fill-color": ["match", ["get", "kind"], "forest", "#d9ecd3", "#c3e6c0"] },
      },
      {
        id: "water",
        type: "fill",
        source: "water",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": WATER },
      },
      {
        id: "rivers",
        type: "line",
        source: "water",
        filter: ["==", ["geometry-type"], "LineString"],
        paint: {
          "line-color": WATER,
          "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.8, 10, 3],
        },
      },
      border,
      ...roads(region.sea),
      {
        id: "rail",
        type: "line",
        source: "rail",
        paint: {
          "line-color": "#7d8590",
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.8, 9, 2.5],
        },
      },
      {
        id: "towns",
        type: "symbol",
        source: "towns",
        layout: {
          "text-field": ["get", "name"],
          "text-font": FONT,
          "text-size": ["interpolate", ["linear"], ["get", "population"], small, 11, large, 15],
          "symbol-sort-key": ["-", 0, ["get", "population"]],
          "text-padding": 6,
        },
        paint: { "text-color": "#3c4043", "text-halo-color": "#fff", "text-halo-width": 1.5 },
      },
    ]),
  };
}

/** The whole world, from the layers of its one packed file, drawn much as a country is. */
export function worldStyle(region: Region): StyleSpecification {
  // The sea, lakes, rivers, main roads and city names are a country map's.
  const country = baseStyle("", { ...region, files: ["water", "roads", "towns"] }).layers;
  const [sea, water, rivers, ...rest] = country as [LayerSpecification, ...LayerSpecification[]];
  const fill = (source: string, colour: string, kind?: string): LayerSpecification => ({
    id: kind ?? source,
    type: "fill",
    source,
    ...(kind && { filter: ["==", ["get", "kind"], kind] }),
    paint: { "fill-color": colour },
  });
  const border = (id: string, colour: string, minzoom: number): LayerSpecification => ({
    id,
    type: "line",
    source: "borders",
    minzoom,
    filter: ["==", ["get", "kind"], id],
    paint: { "line-color": colour },
  });
  const layers = [
    sea,
    fill("ground", LAND),
    fill("areas", "#ffffff", "ice"),
    fill("areas", "#e6e1d6", "urban"),
    water!,
    rivers!,
    border("state", "#b9bdc2", 4),
    border("country", "#8b9097", 0),
    ...rest,
  ];
  // Fewer names the further out, so that the biggest cities are the ones named.
  const named: ExpressionSpecification = [
    ">=",
    ["get", "population"],
    ["step", ["zoom"], 5_000_000, 3, 2_000_000, 5, 300_000, 6, 50_000, 7, 0],
  ];
  return {
    version: 8,
    sources: { world: { type: "vector", url: WORLD_TILES } },
    // Each file of a country map is a layer of the world's. Its roads would hide a small world.
    layers: layers.map((layer) =>
      "source" in layer
        ? ({
            ...layer,
            source: "world",
            "source-layer": layer.source,
            ...(layer.source === "roads" && { minzoom: Math.max(layer.minzoom ?? 0, 4) }),
            ...(layer.id === "towns" && { filter: named }),
          } as LayerSpecification)
        : layer,
    ),
  };
}
