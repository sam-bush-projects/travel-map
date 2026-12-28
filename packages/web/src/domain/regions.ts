import { JAPAN_KM, UTAH_KM, type Distances } from "./rules.js";

// What differs from one region's page to another's.

export type Region = {
  id: string;
  /** What a visitor calls it. */
  name: string;
  title: string;
  /** Where the region's data files are, from the site's root. */
  folder: string;
  bounds: [west: number, south: number, east: number, north: number];
  /** Room around the bounds, in pixels, for a name at the edge. */
  padding: number;
  minZoom: number;
  timeZone: string;
  distances: Distances;
  /**
   * An island country: the sea lies under the ground, which comes from the state file. It also
   * picks the country-sized look: roads, town sizes and icons.
   */
  sea: boolean;
  /** The data files the page loads, besides the journey. */
  files: string[];
};

const UTAH: Region = {
  id: "utah",
  name: "Utah",
  title: "travel-map: a replay across Utah",
  folder: "data/",
  bounds: [-114.1, 36.95, -109.0, 42.05],
  padding: 24,
  minZoom: 5,
  timeZone: "America/Denver",
  distances: UTAH_KM,
  sea: false,
  files: ["state", "parks", "water", "roads", "towns", "landmarks"],
};

const JAPAN: Region = {
  id: "japan",
  name: "Japan",
  title: "travel-map: a replay across Japan",
  folder: "data/japan/",
  bounds: [128.6, 30.9, 146.0, 45.6],
  padding: 12,
  minZoom: 3,
  timeZone: "Asia/Tokyo",
  distances: JAPAN_KM,
  sea: true,
  files: ["state", "parks", "water", "roads", "rail", "towns", "landmarks"],
};

export const REGIONS = [UTAH, JAPAN];

/** The region a page address names, from its query string. Utah when it names no other. */
export function regionFrom(search: string): Region {
  return new URLSearchParams(search).get("region") === JAPAN.id ? JAPAN : UTAH;
}
