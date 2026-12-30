import type { Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTimeline, positionAt } from "../src/domain/replay.js";
import { openSite } from "./browser.js";
import {
  brightness,
  CREDITS,
  DARK,
  drawn,
  hideNames,
  HOUR,
  journey,
  leg,
  LIT,
  offLeg,
  routed,
  type Handle,
} from "./page.js";

type Hideable = { setHidden?: (hidden: boolean) => void };
type Timeline = ReturnType<typeof buildTimeline>;

const real = buildTimeline(journey);

const dateOf = (time: number) =>
  new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "America/Denver" }).format(
    time,
  );

const button = (page: Page, name: "Play" | "Pause") =>
  page.getByRole("button", { name, exact: true });
const slider = (page: Page) => page.getByRole("slider", { name: "Replay position" });

/** Everything the replay shows, read in one go. */
const state = (page: Page) =>
  page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>('#controls input[type="range"]')!;
    return {
      position: (globalThis as Handle).travelMap!.replay.position,
      second: Number(input.value),
      valuetext: input.getAttribute("aria-valuetext"),
      date: document.querySelector("#controls output")!.textContent!.trim(),
    };
  });
const second = async (page: Page) => (await state(page)).second;

/** The position and the date are those of the slider's value. */
async function expectShows(page: Page, timeline: Timeline) {
  const shown = await state(page);
  const want = positionAt(timeline, shown.second);
  expect(shown.position.lon).toBeCloseTo(want.lon, 5);
  expect(shown.position.lat).toBeCloseTo(want.lat, 5);
  expect(Math.abs(shown.position.time - want.time)).toBeLessThan(1_000);
  expect(shown.date).toBe(dateOf(want.time));
  expect(shown.valuetext).toBe(dateOf(want.time));
}

/** The second stays where it is. */
async function expectStill(page: Page) {
  const before = await state(page);
  await page.waitForTimeout(700);
  expect(await state(page)).toEqual(before);
}

/** The replay is running from about this second. */
async function expectPlayingFrom(page: Page, from: number) {
  await button(page, "Pause").waitFor();
  const first = await second(page);
  expect(first).toBeGreaterThanOrEqual(from);
  expect(first).toBeLessThan(from + 5);
  await expect.poll(() => second(page)).toBeGreaterThan(first);
}

/** Paused: Play is offered, nothing moves, and the map shows the slider's value. */
async function expectPaused(page: Page) {
  await button(page, "Play").waitFor();
  await expectStill(page);
  await expectShows(page, real);
}

/** Play, pressed at the end, starts over. Leaves the replay paused. */
async function expectStartsOver(page: Page) {
  await button(page, "Play").click();
  await expectPlayingFrom(page, 0);
  await button(page, "Pause").click();
}

/** Presses a key on the slider, checks what is shown and returns the second. */
async function press(page: Page, key: string) {
  await page.keyboard.press(key);
  await expectShows(page, real);
  return second(page);
}

/** Drags the thumb with the mouse to a part (0 to 1) of the way along. Past an end stops there. */
async function drag(page: Page, to: number, release = true) {
  const from = (await second(page)) / 60;
  const box = (await slider(page).boundingBox())!;
  const [x, y] = [(part: number) => box.x + part * box.width, box.y + box.height / 2];
  // Take hold inside the slider, also when the thumb is at an end.
  await page.mouse.move(x(Math.min(0.99, Math.max(0.01, from))), y);
  await page.mouse.down();
  await page.mouse.move(x(to), y, { steps: 8 });
  if (release) await page.mouse.up();
}

/** The controls are big enough and on screen, nothing scrolls, and the credits are in view. */
async function expectFits(page: Page, width: number, height: number) {
  const map = (await page.locator("#map").boundingBox())!;
  for (const control of [button(page, "Pause").or(button(page, "Play")), slider(page)]) {
    const box = (await control.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y, "under the map").toBeGreaterThanOrEqual(map.y + map.height - 0.5);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
  }
  const size = await page.evaluate(() => {
    const { scrollWidth, scrollHeight } = document.documentElement;
    return { scrollWidth, scrollHeight };
  });
  expect(size).toEqual({ scrollWidth: width, scrollHeight: height });
  for (const name of CREDITS) {
    const uncovered = await page
      .getByText(name)
      .last()
      .evaluate((credit) => {
        const box = credit.closest(".maplibregl-ctrl-attrib")!; // nothing else may be on top
        return [...credit.getClientRects()].every((r) =>
          [r.left + 1, r.left + r.width / 2, r.right - 1].every((x) =>
            box.contains(document.elementFromPoint(x, r.top + r.height / 2)),
          ),
        );
      });
    expect(uncovered, `${name} uncovered`).toBe(true);
  }
}

describe("replay-prototype", () => {
  let site: Awaited<ReturnType<typeof openSite>>;
  beforeAll(async () => {
    site = await openSite();
  });
  afterAll(() => site?.close());

  async function newPage(options?: Parameters<typeof site.browser.newPage>[0]) {
    const page = await site.browser.newPage(options);
    page.setDefaultTimeout(15_000);
    return page;
  }

  for (const [width, height] of [
    [360, 640],
    [1280, 720],
  ] as const) {
    it(`AC-9: at ${width} px, plays, pauses, follows a drag and resumes`, async () => {
      const page = await newPage({ viewport: { width, height } });
      await page.goto(`${site.url}?region=utah`);
      await expectPlayingFrom(page, 0);
      await drawn(page);
      await expectFits(page, width, height);

      await button(page, "Pause").click();
      await expectPaused(page);
      await expectFits(page, width, height);

      // Forward, seen while the mouse is still down, then back.
      await drag(page, 0.7, false);
      expect(Math.abs((await second(page)) - 42)).toBeLessThan(6);
      await expectShows(page, real);
      await page.mouse.up();
      const ahead = await state(page);
      await drag(page, 0.3);
      expect(Math.abs((await second(page)) - 18)).toBeLessThan(6);
      expect((await state(page)).date).not.toBe(ahead.date);
      await expectShows(page, real);
      await expectStill(page);

      const from = await second(page);
      await button(page, "Play").click();
      await expectPlayingFrom(page, from);

      // A drag while playing pauses.
      await drag(page, 0.6);
      await expectPaused(page);

      // The replay pauses itself at the end, and Play then starts over.
      await drag(page, 0.85);
      expect(await second(page)).toBeLessThan(60);
      await button(page, "Play").click();
      await button(page, "Play").waitFor();
      expect(await second(page)).toBe(60);
      await expectShows(page, real);
      await expectFits(page, width, height);
      await expectStartsOver(page);

      // Dragged to the end, Play starts over too.
      await drag(page, 1.1);
      expect(await second(page)).toBe(60);
      await expectStartsOver(page);

      await slider(page).focus();
      expect(await press(page, "End")).toBe(60);
      expect(await press(page, "Home")).toBe(0);
      expect(await press(page, "ArrowRight")).toBeGreaterThan(0);
      await page.close();
    });
  }

  it("AC-9: an icon goes dark again when the slider is dragged back", async () => {
    // North in 11 km hops, one an hour. The stop is at hour 8.
    const points = Array.from({ length: 11 }, (_, i) => ({
      time: i * HOUR,
      lon: -112,
      lat: 39 + i / 10,
    }));
    const stops = [{ ...points[8]!, start: 8 * HOUR, end: 9 * HOUR, label: "Made-up stop" }];
    const page = await newPage();
    await routed(page, { points, stops }, [{ name: "Made-up Peak", lon: -111.95, lat: 39.8 }]);
    await page.goto(`${site.url}?region=utah`);
    await button(page, "Pause").click();
    await drawn(page);
    const icons = () =>
      page.evaluate(() => {
        const found = (globalThis as Handle).travelMap!.map.querySourceFeatures("icons");
        const all = found.map(({ properties: p }) => `${p.kind} ${p.lit} ${p.name}`);
        return [...new Set(all)].sort();
      });
    const lit = ["peak true Made-up Peak", "stop true Made-up stop"];
    const dark = ["peak false ", "stop false "];
    for (const [to, want] of [
      [1.1, lit],
      [0.2, dark],
      [1.1, lit],
      [-0.1, dark],
    ] as const) {
      await drag(page, to);
      await expect.poll(icons, { message: `dragged to ${to}` }).toEqual(want);
    }
    await page.close();
  });

  it("AC-9: the replay doesn't jump ahead after the tab was hidden", async () => {
    const page = await newPage();
    // A headless tab can't really be hidden, so act as one: the page is told, and gets no frames.
    await page.addInitScript(() => {
      const frame = window.requestAnimationFrame.bind(window);
      const held: FrameRequestCallback[] = [];
      let hidden = false;
      Object.defineProperty(document, "hidden", { get: () => hidden });
      Object.defineProperty(document, "visibilityState", {
        get: () => (hidden ? "hidden" : "visible"),
      });
      window.requestAnimationFrame = (callback) => (hidden ? held.push(callback) : frame(callback));
      (globalThis as Hideable).setHidden = (value) => {
        hidden = value;
        document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
        if (!hidden) held.splice(0).forEach(frame);
      };
    });
    await page.goto(`${site.url}?region=utah`);
    await expectPlayingFrom(page, 0);
    await drawn(page);
    const before = await second(page);
    await page.evaluate(() => (globalThis as Hideable).setHidden!(true));
    await page.waitForTimeout(5_000);
    await page.evaluate(() => (globalThis as Hideable).setHidden!(false));
    await page.waitForTimeout(300);
    const after = await second(page);
    expect(after - before, "seconds gained over 5 s hidden").toBeLessThan(3);
    await expect.poll(() => second(page)).toBeGreaterThan(after);
    await page.close();
  });

  it("AC-9: the controls are disabled when the journey is refused", async () => {
    const page = await newPage();
    await routed(page, { points: [{ time: 0, lon: -112, lat: 91 }], stops: [] });
    await page.goto(`${site.url}?region=utah`);
    await page.getByRole("alert").waitFor();
    expect(await button(page, "Play").or(button(page, "Pause")).isDisabled()).toBe(true);
    expect(await slider(page).isDisabled()).toBe(true);
    await page.close();
  });

  it("AC-10: with reduced motion, opens paused at the end with the travelled map clear", async () => {
    // The shared leg and hops, a day apart, so that each has its own date.
    const points = leg.map((point, i) => ({ ...point, time: i * 24 * HOUR }));
    const timeline = buildTimeline({ points, stops: [] });
    const page = await newPage({ reducedMotion: "reduce" });
    await routed(page, { points, stops: [] });
    await page.goto(`${site.url}?region=utah`);
    await page.waitForFunction(() => (globalThis as Handle).travelMap);
    const first = await page.evaluate(() => (globalThis as Handle).travelMap!.replay.position);
    expect(first.time, "from the start").toBe(points.at(-1)!.time);
    await button(page, "Play").waitFor();
    await drawn(page);
    expect(await second(page)).toBe(60);
    await expectShows(page, timeline);
    await expectStill(page);
    await page.evaluate(
      () => void (globalThis as Handle).travelMap!.map.jumpTo({ center: [-112, 39.3], zoom: 9 }),
    );
    await hideNames(page);
    const [near, far] = [await brightness(page, offLeg(10)), await brightness(page, offLeg(30))];
    expect([near.count, far.count], "places looked at, none off the map").toEqual([6, 6]);
    expect(near.min).toBeGreaterThan(LIT);
    expect(far.max).toBeLessThan(DARK);
    await button(page, "Play").click();
    await expectPlayingFrom(page, 0);
    await page.close();
  });

  it("AC-11: shows a frame counter only with ?fps=1", async () => {
    const page = await newPage({ viewport: { width: 360, height: 640 } });
    await page.goto(`${site.url}?region=utah&fps=1`);
    await page.getByText(/^Median \d+ fps$/).waitFor();
    await page.goto(`${site.url}?region=utah`);
    await expectPlayingFrom(page, 0);
    expect(await page.getByText(/fps/i).count()).toBe(0);
    await page.close();
  });
});
