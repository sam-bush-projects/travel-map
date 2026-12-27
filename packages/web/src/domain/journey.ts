import type { Place } from "./geo.js";
import type { Journey, Point, Stop } from "./replay.js";

// Turns loaded data into a journey, or says in words for a visitor what is wrong with it.

function fields(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null)
    throw new Error(`${name} is missing its values.`);
  return value as Record<string, unknown>;
}

function number(value: unknown, name: string, what: string): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new Error(`${name} has no ${what} number.`);
  return value;
}

export function place(from: Record<string, unknown>, name: string): Place {
  const within = (value: unknown, what: string, limit: number) => {
    const degrees = number(value, name, what);
    if (Math.abs(degrees) > limit)
      throw new Error(`${name} has a ${what} outside -${limit} to ${limit}.`);
    return degrees;
  };
  return { lon: within(from.lon, "longitude", 180), lat: within(from.lat, "latitude", 90) };
}

function point(value: unknown, name: string): Point {
  const from = fields(value, name);
  return { time: number(from.time, name, "time"), ...place(from, name) };
}

function stop(value: unknown, name: string): Stop {
  const from = fields(value, name);
  const start = number(from.start, name, "start time");
  const end = number(from.end, name, "end time");
  if (end < start) throw new Error(`${name} ends before it starts.`);
  if (typeof from.label !== "string") throw new Error(`${name} has no label.`);
  return { start, end, ...place(from, name), label: from.label };
}

export function parseJourney(data: unknown): Journey {
  const { points, stops } = fields(data, "The journey");
  if (!Array.isArray(points) || !Array.isArray(stops))
    throw new Error("The journey needs a list of points and a list of stops.");
  if (!points.length) throw new Error("The journey has no points.");
  let before = -Infinity;
  return {
    points: points.map((value, i) => {
      const made = point(value, `Point ${i + 1}`);
      if (made.time < before)
        throw new Error(`Point ${i + 1} is earlier than the point before it.`);
      before = made.time;
      return made;
    }),
    stops: stops.map((value, i) => stop(value, `Stop ${i + 1}`)),
  };
}
