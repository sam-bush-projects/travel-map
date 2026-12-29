import type { ExpressionSpecification, GeoJSONSource, Map } from "maplibre-gl";
import type { Place } from "./domain/geo.js";
import { isLit, landmarkLitFrom, stopLitFrom } from "./domain/icons.js";
import type { Region } from "./domain/regions.js";
import type { Stop, Timeline } from "./domain/replay.js";
import { FONT } from "./style.js";

export type Landmark = Place & { name: string; kind: string };
type Icon = Landmark & { litFrom: number; edge?: boolean };

const SIZE = 22; // CSS pixels
const EDGE = 0.1; // the part of the region's width, from the west, where a name on the left is cut off

// Where a name goes, in ems from its icon: the first place with room.
const PLACES = ["top", [0, 1.1], "bottom", [0, -1.1], "right", [-1.1, 0]];
// At the west edge, never on the left. Above, it sits a little left, clear of the icons beside it.
const EDGE_PLACES = ["bottom", [-0.5, -1.1], "top", [0, 1.1]];
// The other names get the right as a last place, so that an edge name doesn't push a stop's name off.
const NAME_PLACES: ExpressionSpecification = [
  "case",
  ["get", "edge"],
  ["literal", EDGE_PLACES],
  ["literal", [...PLACES, "left", [1.1, 0]]],
];

/** Each kind's badge colour and glyph, drawn in a 22 by 22 square. Our own art. */
const BADGES: Record<string, [string, string]> = {
  stop: [
    "#e4572e",
    "M11 17.5C8 13.5 6.500 11.500 6.500 9a4.500 4.500 0 0 1 9 0c0 2.500-1.500 4.500-4.500 8.500z",
  ],
  peak: ["#8a6248", "M4 15.500L9 7l2.500 4L13.500 8.500 18 15.500z"],
  park: [
    "#2f7d46",
    "M11 4.500L15.500 10.500H13.500L16.500 14.500H12V17.500H10V14.500H5.500L8.500 10.500H6.500z",
  ],
  sight: [
    "#7a4fb5",
    "M11 4.500l1.800 4.200 4.500.4-3.400 3 1 4.400-3.900-2.300-3.900 2.300 1-4.400-3.400-3 4.500-.4z",
  ],
};

/** A round badge with a white rim, drawn at twice its size for sharp screens. */
function badge([colour, glyph]: [string, string]): ImageData {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE * 2;
  const context = canvas.getContext("2d")!;
  context.scale(2, 2);
  context.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 1, 0, 2 * Math.PI);
  context.fillStyle = colour;
  context.fill();
  context.lineWidth = 1.5;
  context.strokeStyle = context.fillStyle = "#fff";
  context.stroke();
  context.fill(new Path2D(glyph));
  return context.getImageData(0, 0, SIZE * 2, SIZE * 2);
}

/** One icon for each place stopped at: the one that lights first. */
function stopIcons(timeline: Timeline, stops: Stop[]): Icon[] {
  const icons = stops.map((stop) => {
    const { lon, lat, label: name } = stop;
    return { lon, lat, name, kind: "stop", litFrom: stopLitFrom(timeline, stop) };
  });
  // A later entry replaces an earlier one, so the first to light goes in last.
  icons.sort((a, b) => b.litFrom - a.litFrom);
  return [...new globalThis.Map(icons.map((i) => [`${i.lon},${i.lat}`, i])).values()];
}

/** The icons for stops and landmarks, lit as the replay reaches them. */
export function iconLayer(
  map: Map,
  timeline: Timeline,
  stops: Stop[],
  second: () => number,
  region: Region,
) {
  let icons = stopIcons(timeline, stops);
  let distances = region.distances; // how near the path lights a landmark
  let places: Landmark[] = [];
  let lit = ""; // what the map has been told

  // An unlit icon has no name: a hidden one would still push town names off the map.
  const collection = () => ({
    type: "FeatureCollection" as const,
    features: icons.map(({ lon, lat, name, kind, litFrom, edge = false }) => {
      const on = isLit(litFrom, second());
      return {
        type: "Feature" as const,
        properties: { kind, lit: on, name: on ? name : "", edge },
        geometry: { type: "Point" as const, coordinates: [lon, lat] },
      };
    }),
  });

  /** Tells the map when an icon has just lit or gone dark. */
  function update() {
    const source = map.getSource<GeoJSONSource>("icons");
    const now = icons.map((icon) => Number(isLit(icon.litFrom, second()))).join("");
    if (!source || now === lit) return;
    lit = now;
    source.setData(collection());
  }

  /** Puts the icons on top of a new style. */
  function add() {
    for (const [kind, look] of Object.entries(BADGES))
      if (!map.hasImage(kind)) map.addImage(kind, badge(look), { pixelRatio: 2 });
    // The style rebuilt after a lost graphics context may have the source and layer already.
    const source = map.getSource<GeoJSONSource>("icons");
    if (source) source.setData(collection());
    else map.addSource("icons", { type: "geojson", data: collection() });
    if (map.getLayer("icons")) return;
    map.addLayer({
      id: "icons",
      type: "symbol",
      source: "icons",
      layout: {
        "icon-image": ["get", "kind"],
        "icon-allow-overlap": true,
        // A whole country is drawn small, so its icons shrink to leave the path in view.
        ...(region.sea && {
          "icon-size": ["interpolate", ["linear"], ["zoom"], 3.8, 0.6, 6, 1],
        }),
        "text-field": ["get", "name"],
        "text-font": FONT,
        "text-size": 11,
        "text-max-width": 7,
        // A whole country's names are too crowded for the edge rule: it would push city names off.
        "text-variable-anchor-offset": region.sea ? ["literal", PLACES] : NAME_PLACES,
        // Landmarks at the edge have the fewest places for a name, so they go first. Then stops.
        "symbol-sort-key": ["case", ["get", "edge"], 0, ["==", ["get", "kind"], "stop"], 1, 2],
        "text-optional": true,
      },
      paint: {
        "icon-opacity": ["case", ["get", "lit"], 1, 0.35],
        "text-color": "#202124",
        "text-halo-color": "#fff",
        "text-halo-width": 1.5,
      },
    });
  }

  /** Changes to another journey, and tells the map. */
  function load(next: Timeline, nextStops: Stop[], nextDistances = distances) {
    [timeline, stops, distances] = [next, nextStops, nextDistances];
    const [west, , east] = region.bounds;
    const made = places.map((p) => {
      const edge = !region.sea && p.lon < west + EDGE * (east - west);
      return { ...p, edge, litFrom: landmarkLitFrom(timeline, p, distances) };
    });
    icons = [...stopIcons(timeline, stops), ...made];
    lit = "stale";
    update();
  }

  function addLandmarks(landmarks: Landmark[]) {
    places = landmarks;
    load(timeline, stops);
  }

  return { add, update, addLandmarks, load };
}
