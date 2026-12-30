// Builds made-up Android Timeline files in the tests. All travel is made up.
import type { Place } from "../src/domain/geo.js";

export const HOME_UTAH = { lon: -112, lat: 39.1 };
export const HOME_JAPAN = { lon: 139.7, lat: 35.7 };
export const ELSEWHERE = { lon: -0.12, lat: 51.5 }; // in neither region

/** A place this many km east and north of another. */
export const move = ({ lon, lat }: Place, east: number, north: number) => ({
  lon: lon + (east * 360) / 40_075 / Math.cos((lat * Math.PI) / 180),
  lat: lat + (north * 360) / 40_075,
});

/** A path entry: a point each hour from `start` (ISO 8601), running north from a place. */
export function path(start: string, from: Place, hours = 3) {
  const times = Array.from({ length: hours }, (_, i) =>
    new Date(Date.parse(start) + i * 3_600_000).toISOString(),
  );
  return {
    startTime: times[0]!,
    endTime: times.at(-1)!,
    timelinePath: times.map((time, i) => ({
      point: `${(from.lat + i * 0.05).toFixed(4)}°, ${from.lon}°`,
      time,
    })),
  };
}

export const android = (...semanticSegments: unknown[]) => JSON.stringify({ semanticSegments });

/** A visit entry: this many hours at a place from `start`, of the kind the file says it is. */
export function visit(start: string, hours: number, at: Place, semanticType?: string, level = 0) {
  return {
    startTime: start,
    endTime: new Date(Date.parse(start) + hours * 3_600_000).toISOString(),
    visit: {
      hierarchyLevel: level,
      topCandidate: { semanticType, placeLocation: { latLng: `${at.lat}°, ${at.lon}°` } },
    },
  };
}

/** Places on four continents, with the hours their clocks are ahead of UTC. */
export const FOUR_PLACES = [
  { ...HOME_UTAH, offset: "-07:00" },
  { ...ELSEWHERE, offset: "+00:00" }, // London
  { lon: 18.42, lat: -33.92, offset: "+02:00" }, // Cape Town
  { lon: 151.2, lat: -33.87, offset: "+11:00" }, // Sydney
];

/** Two middays of travel at each of them: eight days. */
export const fourContinents = () =>
  android(
    ...FOUR_PLACES.flatMap((at, i) =>
      [1, 2].map((day) => path(`2019-0${i + 3}-0${day}T12:00:00${at.offset}`, at)),
    ),
  );

/**
 * A path entry with a point each hour, its times written as a phone writes them: the local clock
 * from `start`, then the offset, which may be none.
 */
export function written(start: string, offset: string, places: Place[]) {
  const first = Date.parse(`${start}Z`);
  const times = places.map(
    (_, i) => new Date(first + i * 3_600_000).toISOString().slice(0, 19) + offset,
  );
  return {
    startTime: times[0]!,
    endTime: times.at(-1)!,
    timelinePath: places.map(({ lon, lat }, i) => ({
      point: `${lat.toFixed(4)}°, ${lon.toFixed(4)}°`,
      time: times[i]!,
    })),
  };
}

/** Three places 5.5 km apart, running north. */
export const north = ({ lon, lat }: Place) => [0, 1, 2].map((i) => ({ lon, lat: lat + i * 0.05 }));

export const CALIFORNIA = { lon: -121.5, lat: 38.6 };

/**
 * California on the evening of 28 February and Japan on the morning of 2 March, by their own
 * clocks: both on 1 March in UTC.
 */
export const acrossThePacific = () =>
  android(
    written("2019-02-28T20:00:00", "-08:00", north(CALIFORNIA)),
    written("2019-03-02T07:00:00", "+09:00", north(HOME_JAPAN)),
  );

/** A 43 km drive east across the date line in Fiji, a point every 4 km. */
export const FIJI_DRIVE = Array.from({ length: 11 }, (_, i) => {
  const lon = 179.8 + i * 0.04;
  return { lon: Number((lon > 180 ? lon - 360 : lon).toFixed(2)), lat: -16.8 };
});
export const fijiDrive = () => android(written("2019-03-02T06:00:00", "+12:00", FIJI_DRIVE));
