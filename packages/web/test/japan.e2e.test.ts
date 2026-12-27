import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { kmToLeg } from "../src/domain/geo.js";
import { parseJourney } from "../src/domain/journey.js";
import { along, buildTimeline } from "../src/domain/replay.js";
import { clearnessAt } from "../src/domain/reveal.js";
import { openSite } from "./browser.js";
import { brightness, DARK, drawn, LIT, setShown, type Handle } from "./page.js";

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
});
