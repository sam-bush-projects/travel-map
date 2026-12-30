import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openSite } from "./browser.js";
import { android, HOME_UTAH, path } from "./made-up-timeline.js";
import { brightness, DARK, drawn, hideNames, LIT, mapBox, type Handle } from "./page.js";

// Two 39 km trips, 80 km and more from home, with five days of a 6 km round trip at home between.
const [south, north] = [38, 39.9].map((lat) => ({ lon: HOME_UTAH.lon, lat }));
const file = android(
  path("2025-06-01T10:00:00-06:00", south!, 8),
  ...[2, 3, 4, 5, 6].flatMap((day) =>
    [0, 0.027, 0].map((north, i) =>
      path(`2025-06-0${day}T1${i}:00:00-06:00`, { lon: -112, lat: HOME_UTAH.lat + north }, 1),
    ),
  ),
  path("2025-06-08T10:00:00-06:00", north!, 8),
);
/** Places beside the line north, around a latitude. */
const around = (lat: number) =>
  [-0.05, 0, 0.05].flatMap((y) => [-0.03, 0.03].map((x) => ({ lon: -112 + x, lat: lat + y })));

describe("journey-pacing", () => {
  let site: Awaited<ReturnType<typeof openSite>>;
  beforeAll(async () => {
    site = await openSite();
  });
  afterAll(() => site?.close());

  it("AC-4: a chosen file replays its two trips, without the routine days between", async () => {
    const page = await site.browser.newPage();
    await page.goto(`${site.url}?region=utah`);
    const button = page.getByRole("button", { name: "Use my Timeline", exact: true });
    await button.click({ trial: true, timeout: 30_000 });
    const chooser = page.waitForEvent("filechooser");
    await button.click();
    const buffer = Buffer.from(file);
    await (await chooser).setFiles({ name: "made-up.json", mimeType: "application/json", buffer });
    const status = page.locator('[role="status"]');
    await expect.poll(() => status.innerText()).toMatch(/your travel/i);

    // Where the path's head is at each second of the replay.
    const lats = await page.evaluate(() => {
      const input = document.querySelector<HTMLInputElement>("#controls input")!;
      return Array.from({ length: 61 }, (_, second) => {
        input.value = String(second);
        input.dispatchEvent(new Event("input"));
        return (globalThis as Handle).travelMap!.replay.position.lat;
      });
    });
    const along = (from: number) => lats.filter((lat) => lat > from - 0.01 && lat < from + 0.36);
    const [first, second] = [along(south!.lat), along(north!.lat)];
    expect(first.length + second.length, `off both trips: ${lats.join()}`).toBe(lats.length);
    for (const trip of [first, second]) expect(new Set(trip).size).toBeGreaterThan(10);
    expect(lats).toEqual([...lats].sort((a, b) => a - b));

    const said = await status.innerText();
    expect(said).toMatch(/\b2 trips\b/);
    expect(said).toMatch(/without routine days|skip\w* routine days|routine days\D*skipped/i);
    expect(said).toMatch(/\b7 of 7 days\b/);

    await drawn(page); // the slider is at 60: all of the replay is cleared
    await hideNames(page);
    const look = async (lat: number, zoom: number, places: ReturnType<typeof around>) => {
      await page.evaluate(
        ([lat, zoom]) =>
          void (globalThis as Handle).travelMap!.map.jumpTo({ center: [-112, lat!], zoom: zoom! }),
        [lat, zoom],
      );
      await drawn(page);
      return brightness(page, places);
    };
    for (const lat of [38.17, 40.07])
      expect((await look(lat, 9, around(lat))).min, `trip at ${lat}`).toBeGreaterThan(LIT);
    const between = [38.75, HOME_UTAH.lat, 39.45].flatMap(around);
    expect((await look(HOME_UTAH.lat, 8, between)).max, "between the trips").toBeLessThan(DARK);

    await page.setViewportSize({ width: 360, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
    await expect.poll(async () => (await mapBox(page)).height).toBeGreaterThanOrEqual(320);
    await page.close();
  });
});
