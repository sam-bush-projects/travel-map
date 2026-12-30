import type { Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { kmToLeg } from "../src/domain/geo.js";
import { parseJourney } from "../src/domain/journey.js";
import { regionFrom } from "../src/domain/regions.js";
import { along, buildTimeline } from "../src/domain/replay.js";
import { clearnessAt } from "../src/domain/reveal.js";
import { openSite } from "./browser.js";
import {
  brightness,
  CREDITS,
  DARK,
  drawn,
  LIT,
  picture,
  setShown,
  wholeRegion,
  type Handle,
} from "./page.js";

/** Waits for the page's replay, and checks that it moves. */
async function replaying(page: Page) {
  const position = () =>
    page.evaluate(() => JSON.stringify((globalThis as Handle).travelMap?.replay.position));
  await page.waitForFunction(() => (globalThis as Handle).travelMap?.replay.position);
  const before = await position();
  await expect.poll(position, { timeout: 5_000 }).not.toBe(before);
}

/** How the page sizes its icons. */
async function iconSize(page: Page) {
  await page.waitForFunction(() => (globalThis as Handle).travelMap?.map.getLayer("icons"));
  return page.evaluate(
    () => (globalThis as Handle).travelMap!.map.getLayoutProperty("icons", "icon-size") as unknown,
  );
}

describe("japan-replay", () => {
  let site: Awaited<ReturnType<typeof openSite>>;
  beforeAll(async () => {
    site = await openSite();
  });
  afterAll(() => site?.close());

  it("AC-1: draws Japan, moves the path, dates it in Japan time and only asks its own host", async () => {
    const page = await site.browser.newPage();
    const requests: string[] = [];
    const problems: string[] = [];
    page.context().on("request", (request) => requests.push(request.url()));
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
      const [type, text] = [message.type(), message.text()];
      if (type === "error" && !/GL Driver Message|GPU stall/.test(text)) problems.push(text);
    });
    page.on("response", (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
    const opened = Date.now();
    await page.goto(`${site.url}?region=japan`);
    const position = () =>
      page.evaluate(() => JSON.stringify((globalThis as Handle).travelMap?.replay.position));
    await page.waitForFunction(() => (globalThis as Handle).travelMap?.replay.position);
    const start = await position();
    await expect.poll(position, { timeout: 5_000 }).not.toBe(start);
    expect(Date.now() - opened, "ms from opening to movement").toBeLessThan(5_000);
    await drawn(page);

    // Back to the start, which also pauses. In Denver that moment is still Mar 18.
    await page.locator("#controls input").fill("0");
    expect(await page.locator("#controls output").innerText()).toBe("Mar 19, 2025");
    for (const name of ["journey", "state"])
      expect(requests).toContain(`${site.url}data/japan/${name}.json`);
    await setShown(page, ["overlay", "icons"], false); // a still picture of the map alone
    const full = await page.screenshot();
    await setShown(page, ["ground"], false);
    expect(full.equals(await page.screenshot()), "pixels from the ground").toBe(false);
    const outside = requests.filter((u) => !u.startsWith(site.url) && !/^(data|blob):/.test(u));
    expect(outside).toEqual([]);
    expect(problems).toEqual([]);
    await page.close();
  });

  it("AC-1: the drawn map clears ground by Japan's distances", async () => {
    const page = await site.browser.newPage({ reducedMotion: "reduce" }); // the whole path
    await page.goto(`${site.url}?region=japan`);
    await page.waitForFunction(() => (globalThis as Handle).travelMap?.replay.position);
    const end = await page.evaluate(() => (globalThis as Handle).travelMap!.replay.position);
    expect(end.lon, "the journey is in Japan").toBeGreaterThan(128);
    await wholeRegion(page); // places all over the country are looked at
    await drawn(page);
    // Names, icons and border lines are darker than clear ground.
    const marks = await page.evaluate(() => {
      const { layers } = (globalThis as Handle).travelMap!.map.getStyle();
      return layers.filter((l) => l.type === "symbol" || l.type === "line").map((l) => l.id);
    });
    await setShown(page, marks, false);

    const json: unknown = await (await fetch(`${site.url}data/japan/journey.json`)).json();
    const timeline = buildTimeline(parseJourney(json));
    // The flight's faint arc shows over the dark, so no sample goes near it.
    const flight = timeline.points.findIndex((p) => p.jump);
    const [from, to] = [timeline.points[flight - 1]!, timeline.points[flight]!];
    const arc = Array.from({ length: 401 }, (_, i) => along(from, to, i / 400));
    const places = Array.from({ length: 70 * 59 }, (_, i) => ({
      lon: 128.7 + (i % 70) * 0.25,
      lat: 31 + Math.floor(i / 70) * 0.25,
    }));
    // Margins around 40 and 65 km: one km scale for the whole map is a few km out.
    const margins = { clear: 33, edge: 75, landmark: 40 };
    const seen = places.map((place) => clearnessAt(timeline, 60, place, margins));
    const lit = places.filter((_, i) => seen[i] === 1);
    const dark = places.filter(
      (place, i) => seen[i] === 0 && arc.every((p) => kmToLeg(place, p, p) > 20),
    );
    expect((await brightness(page, lit)).min, "within 33 km").toBeGreaterThan(LIT);
    expect((await brightness(page, dark)).max, "beyond 75 km").toBeLessThan(DARK);
    await page.close();
  });

  it("AC-4: draws coast, borders, lakes, parks, roads, rail and city names, and shows credits", async () => {
    const page = await site.browser.newPage();
    const problems: string[] = [];
    page.on("response", (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
    await page.goto(`${site.url}?region=japan`);
    await wholeRegion(page);
    await drawn(page);
    const { order, layers } = await page.evaluate(() => {
      const { map } = (globalThis as Handle).travelMap!;
      return { order: map.getLayersOrder(), layers: map.getStyle().layers };
    });
    expect(order.slice(-2)).toEqual(["overlay", "icons"]);
    await setShown(page, ["overlay", "icons"], false); // no dark and no movement: a still picture
    const full = await picture(page);
    expect(await picture(page), "a still picture").toBe(full);
    const from = (source: string) =>
      layers.flatMap((l) => ("source" in l && l.source === source ? [l.id] : []));
    const groups: [string, string[]][] = [
      ["the coast", ["ground"]],
      ["prefecture borders", ["state"]],
      ...["water", "parks", "roads", "rail", "towns"].map((s): [string, string[]] => [s, from(s)]),
    ];
    for (const [name, ids] of groups) {
      expect(ids, `layers of ${name}`).not.toEqual([]);
      await setShown(page, ids, false);
      expect(await picture(page), `pixels from ${name}`).not.toBe(full);
      await setShown(page, ids, true);
    }
    const names = await page.evaluate(
      (ids) =>
        (globalThis as Handle)
          .travelMap!.map.queryRenderedFeatures({ layers: ids })
          .map((f) => String(f.properties.name)),
      from("towns"),
    );
    expect(names, "city names on the whole map").not.toEqual([]);
    expect(names.filter((name) => !/^[\p{Script=Latin}\p{M} '’.-]+$/u.test(name))).toEqual([]);
    expect(await page.getByRole("alert").isVisible(), "nothing is missing").toBe(false);
    expect(problems).toEqual([]);
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 720 });
      for (const name of CREDITS) {
        const credit = page.getByText(name).last();
        const box = (await credit.isVisible()) ? await credit.boundingBox() : null;
        const { x, y, width: wide, height } = box ?? { x: -1, y: -1, width: 0, height: 0 };
        const inside = x >= 0 && y >= 0 && x + wide <= width && y + height <= 720;
        expect(inside, `${name} shown in full at ${width} px`).toBe(true);
      }
    }
    await page.close();
  });

  it("AC-4: makes icons smaller below zoom 6, on Japan's page only", async () => {
    const page = await site.browser.newPage();
    await page.goto(`${site.url}?region=utah`);
    expect(await iconSize(page), "Utah's icons stay as they are").toBeUndefined();
    await page.goto(`${site.url}?region=japan`);
    expect(await iconSize(page), "Japan's icons").toEqual([
      "interpolate",
      expect.any(Array),
      ["zoom"],
      ...[3.8, 0.6, 6, 1],
    ]);
    await page.close();
  });

  it("AC-4: says part of the map is missing, and carries on replaying", async () => {
    for (const name of ["water", "rail", "landmarks"]) {
      const page = await site.browser.newPage();
      await page.route(`**/data/japan/${name}.json`, (route) => route.fulfill({ status: 404 }));
      await page.goto(`${site.url}?region=japan`);
      const alert = page.getByRole("alert");
      await expect
        .poll(() => alert.isVisible(), { timeout: 10_000, message: `an alert for ${name}` })
        .toBe(true);
      expect(await alert.innerText(), name).toMatch(/part of the map could not be loaded/i);
      await replaying(page);
      await page.close();
    }
  });

  it.each([360, 1280])(
    "AC-5: at %i px, each region's link opens the other's replay, with no sideways scroll",
    async (width) => {
      const page = await site.browser.newPage({ viewport: { width, height: 720 } });
      const scrollWidth = () => page.evaluate(() => document.documentElement.scrollWidth);

      /** Clicks the link named after the other region, once it has been looked over. */
      async function follow(name: "Japan" | "Utah") {
        await drawn(page);
        expect(await scrollWidth(), `width of the page that links to ${name}`).toBe(width);
        const link = page.getByRole("link", { name: new RegExp(name) });
        await link.waitFor({ timeout: 10_000 });
        const box = (await link.boundingBox())!;
        expect(box.height, `height of the link to ${name}`).toBeGreaterThanOrEqual(44);
        const credits = (await page.locator(".maplibregl-ctrl-attrib").boundingBox())!;
        const apart =
          box.x + box.width <= credits.x ||
          credits.x + credits.width <= box.x ||
          box.y + box.height <= credits.y ||
          credits.y + credits.height <= box.y;
        expect(apart, `the link to ${name} is clear of the credits`).toBe(true);
        await link.click();
      }

      /** The page now shows this region's replay. */
      async function opened(search: string) {
        const { title, bounds } = regionFrom(search);
        await page.waitForFunction(
          (title) => document.title === title && (globalThis as Handle).travelMap?.replay.position,
          title,
          { timeout: 30_000 },
        );
        await replaying(page);
        const { lon, lat } = await page.evaluate(
          () => (globalThis as Handle).travelMap!.replay.position,
        );
        const [west, south, east, north] = bounds;
        const inside = lon >= west && lon <= east && lat >= south && lat <= north;
        expect(inside, `${lon}, ${lat} is in ${title}`).toBe(true);
        expect(page.url().startsWith(site.url), page.url()).toBe(true);
      }

      await page.goto(`${site.url}?region=utah`);
      await opened("?region=utah");
      await follow("Japan");
      await opened("?region=japan");
      await follow("Utah");
      await opened("?region=utah");
      await drawn(page);
      expect(await scrollWidth()).toBe(width);
      await page.close();
    },
  );
});
