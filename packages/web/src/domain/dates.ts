import type { Point } from "./replay.js";

// Local clock times, given as ms to be read as if they were UTC.

// Time zones are whole quarter hours from UTC, so a zone's clock only changes between two of them.
const QUARTER_HOUR = 900_000;

/** A zone is slow to ask, and a long history has many points in each quarter hour. */
function byQuarterHour(work: (time: number) => number): (time: number) => number {
  let quarter = NaN;
  let made = 0;
  return (time) => {
    const now = Math.floor(time / QUARTER_HOUR);
    if (now !== quarter) [quarter, made] = [now, work(time)];
    return made;
  };
}

/** A point's time on the zone's clock, or with no zone on the clock its file wrote. */
export function clockOf(timeZone?: string): (point: Point) => number {
  if (!timeZone) return ({ time, offset = 0 }) => time + offset * 60_000;
  const format = new Intl.DateTimeFormat("en-US", {
    ...{ year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" },
    hourCycle: "h23",
    timeZone,
  });
  const ahead = byQuarterHour((time) => {
    const parts = Object.fromEntries(format.formatToParts(time).map((p) => [p.type, +p.value]));
    const wall = Date.UTC(parts.year!, parts.month! - 1, parts.day, parts.hour, parts.minute);
    return wall - Math.floor(time / 60_000) * 60_000;
  });
  return ({ time }) => time + ahead(time);
}
