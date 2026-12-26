import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";

const WATER = "#9fd3ea";
// The device's own fonts, so no glyphs are fetched.
const FONT = ["system-ui", "sans-serif"];

/** A road class as a casing under a fill. Highways are yellow. */
function road(kind: string, width: number, highway: boolean): LayerSpecification[] {
  const wide = (k: number): ExpressionSpecification => {
    return ["interpolate", ["exponential", 1.4], ["zoom"], 5, width * k, 11, width * 3 * k];
  };
  const base = {
    type: "line",
    source: "roads",
    filter: ["==", ["get", "class"], kind] as ExpressionSpecification,
    minzoom: kind === "secondary" ? 6.5 : 0,
  } as const;
  const [casing, fill] = highway ? ["#e0a53a", "#fbd574"] : ["#c9cdd2", "#ffffff"];
  return [
    { ...base, id: `${kind}-case`, paint: { "line-color": casing, "line-width": wide(1.7) } },
    { ...base, id: kind, paint: { "line-color": fill, "line-width": wide(1) } },
  ];
}

/** The light street-map look, from the files at `data`. */
export function baseStyle(data: string): StyleSpecification {
  return {
    version: 8,
    sources: Object.fromEntries(
      ["state", "parks", "water", "roads", "towns"].map((name) => [
        name,
        { type: "geojson" as const, data: `${data}${name}.json` },
      ]),
    ),
    layers: [
      { id: "ground", type: "background", paint: { "background-color": "#f3f1ec" } },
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
      {
        id: "state",
        type: "line",
        source: "state",
        paint: { "line-color": "#9aa0a6", "line-width": 1.2, "line-dasharray": [4, 2] },
      },
      ...road("secondary", 0.5, false),
      ...road("primary", 0.9, false),
      ...road("trunk", 1.4, true),
      ...road("motorway", 1.9, true),
      {
        id: "park-names",
        type: "symbol",
        source: "parks",
        minzoom: 6.3,
        filter: ["==", ["get", "kind"], "national_park"],
        layout: {
          "text-field": ["get", "name"],
          "text-font": FONT,
          "text-size": 11,
          "text-max-width": 7,
        },
        paint: { "text-color": "#2f7d46", "text-halo-color": "#fff", "text-halo-width": 1.2 },
      },
      {
        id: "towns",
        type: "symbol",
        source: "towns",
        layout: {
          "text-field": ["get", "name"],
          "text-font": FONT,
          "text-size": ["interpolate", ["linear"], ["get", "population"], 2000, 11, 200000, 15],
          "symbol-sort-key": ["-", 0, ["get", "population"]],
          "text-padding": 6,
        },
        paint: { "text-color": "#3c4043", "text-halo-color": "#fff", "text-halo-width": 1.5 },
      },
    ],
  };
}
