import { fileURLToPath } from "node:url";
import type { GeoJSONSource } from "maplibre-gl";
import type { Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { kmToLeg } from "../src/domain/geo.js";
import { openSite } from "./browser.js";
import {
  brightness,
  DARK,
  drawn,
  hideNames,
  HOUR,
  journey,
  leg,
  LIT,
  offLeg,
  type Handle,
} from "./page.js";

const file = fileURLToPath(new URL("fixtures/timeline/android.json", import.meta.url));
const T0 = Date.parse("2019-07-04T08:00:00-06:00");
// Points of the demo's path, far from all of the file's travel.
const demoOnly = journey.points.filter(
  (p) => Math.min(...leg.map((b, i) => kmToLeg(p, leg[i - 1] ?? b, b))) > 40,
);

/** Takes the graphics context away. The handle is what can give it back. */
const lose = (page: Page) =>
  page.evaluateHandle(async () => {
    const canvas = document.querySelector("canvas")!;
    const loss = canvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    const lost = new Promise((done) => canvas.addEventListener("webglcontextlost", done));
    loss.loseContext();
    await lost;
    return loss;
  });

const restore = (loss: Awaited<ReturnType<typeof lose>>) =>
  loss.evaluate(async (extension) => {
    const canvas = document.querySelector("canvas")!;
    const restored = new Promise((done) => canvas.addEventListener("webglcontextrestored", done));
    setTimeout(() => extension.restoreContext(), 100);
    await restored;
  });

const loseAndRestore = async (page: Page) => restore(await lose(page));

describe("timeline-import", () => {
  let site: Awaited<ReturnType<typeof openSite>>;
  beforeAll(async () => {
    site = await openSite();
  });
  afterAll(() => site?.close());

  it("AC-2: a lost graphics context brings back the icons and asks the network for nothing", async () => {
    const page = await site.browser.newPage();
    await page.goto(site.url);
    await drawn(page);
    // The landmarks are in once the map has an icon that isn't a stop.
    await page.waitForFunction(async () => {
      const { map } = (globalThis as Handle).travelMap!;
      const data = await map.getSource<GeoJSONSource>("icons")?.getData();
      return (data as { features: { properties: { kind: string } }[] } | undefined)?.features.some(
        (feature) => feature.properties.kind !== "stop",
      );
    });
    await drawn(page);

    const requests: string[] = [];
    page.context().on("request", (request) => requests.push(request.url()));
    await loseAndRestore(page);
    const layers = () =>
      page.evaluate(() => (globalThis as Handle).travelMap!.map.getLayersOrder());
    await expect.poll(layers, { timeout: 10_000 }).toContain("overlay");
    await drawn(page);

    expect(requests.filter((url) => !/^(blob|data):/.test(url))).toEqual([]);
    expect(await page.getByRole("alert").isVisible()).toBe(false);
    // The slider, not its fieldset: Playwright calls a disabled fieldset itself enabled.
    const slider = page.getByRole("slider", { name: "Replay position" });
    expect(await slider.isEnabled()).toBe(true);
    const order = await layers();
    expect(order).toContain("icons");
    expect(order.indexOf("icons")).toBeGreaterThan(order.indexOf("overlay"));
    const time = () => page.evaluate(() => (globalThis as Handle).travelMap!.replay.position.time);
    await slider.fill("10");
    const early = await time();
    await slider.fill("40");
    await expect.poll(time).toBeGreaterThan(early);
    await page.close();
  });

  it("AC-2: replays the chosen file, asks the network for nothing and keeps nothing", async () => {
    const page = await site.browser.newPage();
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto(site.url);
    const button = page.getByRole("button", { name: "Use my Timeline", exact: true });
    await button.click({ trial: true, timeout: 30_000 }); // waits until it is enabled
    // Not getByRole: the date's <output> has that role too.
    const status = page.locator('[role="status"]');
    expect(await status.innerText()).toMatch(/made[ -]up/i);

    // The whole demo, lit, so that what the file leaves dark was cleared before.
    await page.getByRole("slider", { name: "Replay position" }).fill("60");
    await drawn(page);
    await hideNames(page);
    await expect.poll(async () => (await brightness(page, demoOnly)).min).toBeGreaterThan(DARK);

    const requests: string[] = [];
    const messages: string[] = [];
    page.context().on("request", (request) => requests.push(request.url()));
    page.on("console", (message) => messages.push(message.text()));
    const address = page.url();
    const chooser = page.waitForEvent("filechooser");
    await button.click();
    await (await chooser).setFiles(file);

    const position = () => page.evaluate(() => (globalThis as Handle).travelMap!.replay.position);
    // The file's own time: the replay has passed its long leg.
    const passed = async () => {
      const { time } = await position();
      return time >= T0 + HOUR && time < T0 + 32 * HOUR; // the demo's time is years later
    };
    await expect.poll(passed, { timeout: 70_000 }).toBe(true);
    const first = await position();
    expect(first.lat).toBeGreaterThan(39);
    expect(first.lat).toBeLessThan(39.6);
    await expect.poll(async () => (await position()).time).toBeGreaterThan(first.time);
    expect(await page.locator("#controls output").innerText()).toMatch(/^Jul [45], 2019$/);
    expect(await status.innerText()).not.toMatch(/made[ -]up/i);

    await drawn(page);
    await hideNames(page);
    expect((await brightness(page, demoOnly)).max, "only the demo").toBeLessThan(DARK);
    await page.evaluate(
      () => void (globalThis as Handle).travelMap!.map.jumpTo({ center: [-112, 39.3], zoom: 9 }),
    );
    await drawn(page);
    const lit = async () => (await brightness(page, offLeg(10))).min;
    const dark = async () => (await brightness(page, offLeg(30))).max;
    await expect.poll(lit).toBeGreaterThan(LIT);
    await expect.poll(dark).toBeLessThan(DARK);
    // The last is Chrome's note on brightness() in page.ts reading pixels, not on the site.
    const noise =
      /GL Driver Message|GPU stall|Canvas2D: Multiple readback operations using getImageData/;
    expect(messages.filter((text) => !noise.test(text))).toEqual([]);

    await loseAndRestore(page);
    // Lit ground first: a blank canvas is dark too.
    await expect.poll(lit, { timeout: 10_000 }).toBeGreaterThan(LIT);
    await expect.poll(dark).toBeLessThan(DARK);

    expect(requests.filter((url) => !/^(blob|data):/.test(url))).toEqual([]);
    expect(await page.getByRole("alert").isVisible()).toBe(false);
    const kept = await page.evaluate(async () => ({
      local: localStorage.length,
      session: sessionStorage.length,
      databases: (await indexedDB.databases()).length,
      caches: (await caches.keys()).length,
      cookies: document.cookie,
    }));
    expect(kept).toEqual({ local: 0, session: 0, databases: 0, caches: 0, cookies: "" });
    expect(await page.context().cookies()).toEqual([]);
    expect(page.url()).toBe(address);
    // Nothing of the file's in the console, even as the graphics came back.
    expect(messages.filter((text) => /°|-11[12]\.|39\.\d|2019|semantic/.test(text))).toEqual([]);
    expect(problems).toEqual([]);
    await page.close();
  });

  it("AC-2: a file chosen while the graphics are lost replays once they are back", async () => {
    const page = await site.browser.newPage();
    await page.goto(site.url);
    const button = page.getByRole("button", { name: "Use my Timeline", exact: true });
    await button.click({ trial: true, timeout: 30_000 });

    const loss = await lose(page);
    const chooser = page.waitForEvent("filechooser");
    await button.click();
    await (await chooser).setFiles(file);
    const status = page.locator('[role="status"]');
    await expect.poll(() => status.innerText()).not.toMatch(/made[ -]up|reading/i);
    await restore(loss);

    await expect.poll(() => status.innerText()).toMatch(/your travel/i);
    expect(await page.getByRole("alert").allInnerTexts()).toEqual([]); // none showing
    expect(await page.getByRole("slider", { name: "Replay position" }).isEnabled()).toBe(true);
    const time = () => page.evaluate(() => (globalThis as Handle).travelMap!.replay.position.time);
    const first = await time();
    expect(first).toBeGreaterThanOrEqual(T0);
    expect(first).toBeLessThan(T0 + 32 * HOUR);
    await expect.poll(time).toBeGreaterThan(first);

    const layers = () =>
      page.evaluate(() => (globalThis as Handle).travelMap!.map.getLayersOrder());
    await expect.poll(layers, { timeout: 10_000 }).toContain("overlay");
    const order = await layers();
    expect(order).toContain("icons");
    expect(order.indexOf("icons")).toBeGreaterThan(order.indexOf("overlay"));

    await page.getByRole("slider", { name: "Replay position" }).fill("60"); // all of it, lit
    await drawn(page);
    await hideNames(page);
    expect((await brightness(page, demoOnly)).max, "only the demo").toBeLessThan(DARK);
    await page.evaluate(
      () => void (globalThis as Handle).travelMap!.map.jumpTo({ center: [-112, 39.3], zoom: 9 }),
    );
    await drawn(page);
    await expect.poll(async () => (await brightness(page, offLeg(10))).min).toBeGreaterThan(LIT);
    await expect.poll(async () => (await brightness(page, offLeg(30))).max).toBeLessThan(DARK);
    await page.close();
  });
});
