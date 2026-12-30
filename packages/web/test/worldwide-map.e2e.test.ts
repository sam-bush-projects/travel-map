import type { Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { kmToLeg, type Place } from "../src/domain/geo.js";
import { openSite } from "./browser.js";
import { FOUR_PLACES, fourContinents } from "./made-up-timeline.js";
import { drawn, held, picture, setShown, type Handle } from "./page.js";

const MAP_FILE = "data/world/world.pmtiles";
const local = (url: string) => /^(blob|data):/.test(url);

describe("worldwide-map", () => {
  let site: Awaited<ReturnType<typeof openSite>>;
  beforeAll(async () => {
    site = await openSite();
  });
  afterAll(() => site?.close());
  afterEach(() => site.mend());

  /** A page on its way to the world map, and what it shows. */
  async function opened() {
    const page = await site.browser.newPage({ viewport: { width: 800, height: 600 } });
    const requests: string[] = [];
    const problems: string[] = [];
    page.context().on("request", (request) => requests.push(request.url()));
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto(`${site.url}?region=world`);
    const button = page.getByRole("button", { name: "Use my Timeline", exact: true });
    // Not getByRole: the date's <output> has that role too.
    const status = page.locator('[role="status"]');
    const ready = () => button.click({ trial: true, timeout: 30_000 });
    return { page, requests, problems, button, status, ready };
  }

  it("AC-1: draws from one map file of at most 10 MB, all of it before a file can be chosen", async () => {
    const half = site.damage(MAP_FILE, "held");
    const { page, requests, problems, button, status, ready } = await opened();
    await expect.poll(() => status.innerText()).toContain("Loading the world map");
    await expect.poll(half.asked, { message: "the map file is asked for" }).toBe(true);
    await page.waitForTimeout(1_000);
    expect(await button.isEnabled(), "with half of the map").toBe(false);
    // The response began with the first half: it is the end of the request that is waited for.
    const file = page.waitForEvent("requestfinished", (r) => r.url().endsWith(".pmtiles"));
    half.release();
    const body = await (await (await file).response())!.body();
    expect(body.length).toBeLessThanOrEqual(10_000_000);
    await ready();

    await held(page, { center: [8, 48], zoom: 5 }); // the Alps and the country round them
    await drawn(page);
    await setShown(page, ["overlay"], false);
    for (const source of ["ground", "water", "roads", "borders", "towns"]) {
      const ids = await page.evaluate((source) => {
        const { layers } = (globalThis as Handle).travelMap!.map.getStyle();
        return layers
          .filter((l) => "source-layer" in l && l["source-layer"] === source)
          .map((l) => l.id);
      }, source);
      const before = await picture(page);
      await setShown(page, ids, false);
      expect(await picture(page), `the map without its ${source}`).not.toBe(before);
      await setShown(page, ids, true);
    }

    expect(requests.filter((url) => url.endsWith(".pmtiles"))).toEqual([`${site.url}${MAP_FILE}`]);
    expect(requests.filter((url) => !local(url) && !url.startsWith(site.url))).toEqual([]);
    const others = /\/data\/(japan\/|(state|parks|water|roads|rail|towns|landmarks)\.json)/;
    expect(requests.filter((url) => others.test(url))).toEqual([]);
    expect(problems).toEqual([]);
    await page.close();
  });

  /** Whether the replay, sought from end to end, comes within 50 km of each place. */
  const replayed = (page: Page, places: Place[]) =>
    page
      .evaluate(() => {
        const slider = document.querySelector<HTMLInputElement>("#controls input")!;
        return Array.from({ length: 601 }, (_, i) => {
          slider.value = String(i / 10);
          slider.dispatchEvent(new Event("input"));
          return (globalThis as Handle).travelMap!.replay.position;
        });
      })
      .then((seen) => places.map((place) => seen.some((p) => kmToLeg(p, place, place) < 50)));

  it("AC-2: replays travel on four continents, counts its days and asks the network for nothing", async () => {
    const { page, requests, problems, button, status, ready } = await opened();
    await ready();
    await drawn(page);
    await page.context().setOffline(true);
    requests.length = 0;
    const chooser = page.waitForEvent("filechooser");
    await button.click();
    const buffer = Buffer.from(fourContinents());
    await (await chooser).setFiles({ name: "made-up.json", mimeType: "application/json", buffer });
    await expect.poll(() => status.innerText()).toMatch(/^Your travel: 8 days\./);
    expect(await replayed(page, FOUR_PLACES)).toEqual([true, true, true, true]);

    for (let zoom = 0; zoom <= 11; zoom++) {
      const { lon, lat } = FOUR_PLACES[zoom % 4]!;
      await held(page, { center: [lon, lat], zoom });
      await drawn(page);
      const features = await page.evaluate(
        () => (globalThis as Handle).travelMap!.map.queryRenderedFeatures().length,
      );
      expect(features, `map features at zoom ${zoom}`).toBeGreaterThan(0);
    }

    expect(requests.filter((url) => !local(url))).toEqual([]);
    expect(await page.getByRole("alert").isVisible()).toBe(false);
    expect(problems).toEqual([]);
    await page.close();
  });

  it.each(["missing", "broken off", "short"] as const)(
    "AC-3: with the map file %s, says the map can't be loaded and takes no file",
    async (how) => {
      site.damage(MAP_FILE, how);
      const { page, button } = await opened();
      const alert = page.getByRole("alert");
      await expect.poll(() => alert.isVisible(), { message: "an alert" }).toBe(true);
      expect(await alert.innerText()).toMatch(/map could not be loaded/i);
      await page.waitForTimeout(2_000); // nothing turns the button on afterwards
      expect(await button.isEnabled()).toBe(false);
      await page.close();
    },
  );
});
