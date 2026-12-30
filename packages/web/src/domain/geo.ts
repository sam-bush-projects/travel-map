const EQUATOR_KM = 40_075;
export const MAX_LAT = 85.0511; // where Web Mercator's square ends
const radians = (degrees: number) => (degrees * Math.PI) / 180;

export type Place = { lon: number; lat: number };

/** Web Mercator position: the world is the square from 0 to 1, north at 0. */
export function mercator({ lon, lat }: Place): [number, number] {
  const sin = Math.sin(radians(Math.min(MAX_LAT, Math.max(-MAX_LAT, lat))));
  return [(lon + 180) / 360, 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)];
}

/** The longitude and latitude at a Web Mercator position. */
export function fromMercator(x: number, y: number): [number, number] {
  return [x * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI];
}

/** Ground distance covered by one Mercator unit at this latitude. */
export const kmPerUnit = (lat: number) => EQUATOR_KM * Math.cos(radians(lat));

/** Great-circle distance, good at any length and across the date line. */
export function kmBetween(a: Place, b: Place): number {
  const half = (from: number, to: number) => Math.sin(radians(to - from) / 2) ** 2;
  const cosines = Math.cos(radians(a.lat)) * Math.cos(radians(b.lat));
  const chord = half(a.lat, b.lat) + cosines * half(a.lon, b.lon);
  return (EQUATOR_KM / Math.PI) * Math.asin(Math.min(1, Math.sqrt(chord)));
}

/** Distance from a place to the straight leg a–b. Good for legs of tens of km. */
export function kmToLeg(place: Place, a: Place, b: Place): number {
  const east = (EQUATOR_KM / 360) * Math.cos(radians(place.lat));
  const north = EQUATOR_KM / 360;
  const [ax, ay] = [(a.lon - place.lon) * east, (a.lat - place.lat) * north];
  const [dx, dy] = [(b.lon - a.lon) * east, (b.lat - a.lat) * north];
  const along = -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1);
  const t = Math.min(1, Math.max(0, along));
  return Math.hypot(ax + t * dx, ay + t * dy);
}
