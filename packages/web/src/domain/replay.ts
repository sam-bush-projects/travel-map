import type { Place } from "./geo.js";
import { REPLAY_SECONDS } from "./rules.js";

export type Point = Place & { time: number };
export type Stop = Place & { start: number; end: number; label: string };
export type Journey = { points: Point[]; stops: Stop[] };
/** The journey's points, each with the replay second at which the path reaches it. */
export type Timeline = { points: (Point & { at: number })[] };

/** Replay time is linear in journey time. */
export function buildTimeline({ points }: Journey): Timeline {
  const start = points[0]!.time;
  const length = points.at(-1)!.time - start || 1;
  return {
    points: points.map((p) => ({ ...p, at: ((p.time - start) / length) * REPLAY_SECONDS })),
  };
}

/** Where the path's head is at a replay second, and the journey time there. */
export function positionAt({ points }: Timeline, second: number): Point {
  const next = points.findIndex((p, i) => i > 0 && p.at >= second);
  const b = points[next] ?? points.at(-1)!;
  const a = points[next - 1] ?? b;
  const t = Math.min(1, Math.max(0, (second - a.at) / (b.at - a.at || 1)));
  const mix = (from: number, to: number) => from * (1 - t) + to * t;
  return { time: mix(a.time, b.time), lon: mix(a.lon, b.lon), lat: mix(a.lat, b.lat) };
}
