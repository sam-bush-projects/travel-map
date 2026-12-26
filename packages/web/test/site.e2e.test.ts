import { readFile } from "node:fs/promises";
import type { Map } from "maplibre-gl";
import type { Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { kmToLeg, type Place } from "../src/domain/geo.js";
import type { Journey, Point } from "../src/domain/replay.js";
import { openSite } from "./browser.js";

type Handle = { travelMap?: { map: Map; replay: { position: Point } } };

const [DARK, LIT] = [60, 80]; // brightness limits: the dark is about 30, clear ground 110 to 145
const data = await readFile(new URL("../public/data/journey.json", import.meta.url), "utf8");
const { points } = JSON.parse(data) as Journey;
const travelled = points.slice(0, 8);
const km = (place: Place, path: Place[]) =>
  Math.min(...path.slice(1).map((b, i) => kmToLeg(place, path[i]!, b)));
// About 1 km from the travelled legs, and a grid of places 5 km or more from the whole path.
const near = travelled
  .flatMap(({ lon, lat }) => [-1, 1].map((side) => ({ lon, lat: lat + side / 111.2 })))
  .filter((place) => km(place, travelled) > 0.7);
const away = Array.from({ length: 1200 }, (_, i) => i)
  .map((i) => ({ lon: -110.28 + (i % 40) * 0.03, lat: 38.12 + Math.floor(i / 40) * 0.03 }))
  .filter((place) => km(place, points) > 4.9);

/** Lowest and highest brightness (0 to 255) of the places in view, clear of the credits. */
async function brightness(page: Page, places: Place[], shot?: string) {
  const png = shot ?? (await page.screenshot()).toString("base64");
  const seen = await page.evaluate(
    async ([png, places]) => {
      const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes]));
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
      context.drawImage(image, 0, 0);
      return places
        .map((place) => (globalThis as Handle).travelMap!.map.project(place))
        .filter(({ x, y }) => x > 5 && y > 5 && x < image.width - 5 && y < image.height - 60)
        .map(({ x, y }) => Math.max(...context.getImageData(x, y, 1, 1).data.slice(0, 3)));
    },
    [png, places] as const,
  );
  expect(seen.length).toBeGreaterThan(4);
  return { min: Math.min(...seen), max: Math.max(...seen) };
}

const drawn = (page: Page) =>
  page.waitForFunction(() => {
    const map = (globalThis as Handle).travelMap?.map;
    return map?.loaded() && map.areTilesLoaded();
  });

/** Waits for the travelled legs, and zooms in so the trail's glow is far narrower than 1 km. */
async function zoomIn(page: Page) {
  const reached = (time: number) => (globalThis as Handle).travelMap!.replay.position.time > time;
  await page.waitForFunction(() => (globalThis as Handle).travelMap);
  await page.waitForFunction(reached, travelled.at(-1)!.time);
  await page.evaluate(
    (center) => void (globalThis as Handle).travelMap!.map.jumpTo({ center, zoom: 11 }),
    travelled[4]!,
  );
  await drawn(page);
}

const routed = (page: Page, json: unknown) =>
  page.route("**/data/journey.json", (route) => route.fulfill({ json }));

/** Eight places 1.4 km or less around a point. */
const around = ({ lon, lat }: Place) =>
  [-1, 0, 1]
    .flatMap((x) => [-1, 0, 1].map((y) => ({ lon: lon + x / 87, lat: lat + y / 111.2 })))
    .filter((place) => place.lon !== lon || place.lat !== lat);

describe("replay-prototype", () => {
  let site: Awaited<ReturnType<typeof openSite>>;
  beforeAll(async () => {
    site = await openSite();
  });
  afterAll(() => site?.close());

  it("AC-7: opens dark, from the first paint and while terrain downloads", async () => {
    const page = await site.browser.newPage();
    await page.setContent('<body style="background:#000">'); // not the blank page's white
    const frames: string[] = []; // the frames Chrome paints
    const chrome = await page.context().newCDPSession(page);
    chrome.on("Page.screencastFrame", ({ data, sessionId }) => {
      frames.push(data);
      void chrome.send("Page.screencastFrameAck", { sessionId });
    });
    await chrome.send("Page.startScreencast", { format: "png" });
    const held: (() => void)[] = [];
    await page.route("**/*.png", async (route) => {
      await new Promise<void>((release) => held.push(release));
      await route.continue();
    });
    await page.goto(site.url);
    await expect.poll(() => held.length, { timeout: 10_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(1_000);
    const seen = [(await brightness(page, away)).max];
    for (const frame of [...frames]) seen.push((await brightness(page, away, frame)).max);
    expect(frames.length).toBeGreaterThan(0);
    expect(Math.max(...seen), `now, then per frame: ${seen}`).toBeLessThan(DARK);
    await page.close();
  });

  it("AC-4: the drawn map is lit 1 km from the path and dark 5 km away", async () => {
    const page = await site.browser.newPage();
    await page.goto(site.url);
    await zoomIn(page);
    expect((await brightness(page, near)).min).toBeGreaterThan(LIT);
    expect((await brightness(page, away)).max).toBeLessThan(DARK);
    await page.close();
  });

  it("AC-7: the dark comes back after the browser drops the graphics", async () => {
    const page = await site.browser.newPage();
    await page.goto(site.url);
    await zoomIn(page);
    await page.evaluate(async () => {
      const canvas = document.querySelector("canvas")!;
      const loss = canvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
      const lost = new Promise((done) => canvas.addEventListener("webglcontextlost", done));
      loss.loseContext();
      await lost;
      setTimeout(() => loss.restoreContext(), 100);
      await new Promise((done) => canvas.addEventListener("webglcontextrestored", done));
    });
    // Lit ground first: a blank canvas is dark too.
    const lit = async () => (await brightness(page, near)).min;
    await expect.poll(lit, { timeout: 10_000 }).toBeGreaterThan(LIT);
    const dark = async () => (await brightness(page, away)).max;
    await expect.poll(dark, { timeout: 5_000 }).toBeLessThan(DARK);
    await page.close();
  });

  it("AC-7: draws the map, moves the path and only asks its own host", async () => {
    const page = await site.browser.newPage();
    const requests: string[] = [];
    const problems: string[] = [];
    page.context().on("request", (request) => requests.push(request.url()));
    page.on("pageerror", (error) => problems.push(error.message));
    // MapLibre logs tile and worker failures; drivers log performance notes.
    page.on("console", (message) => {
      const [type, text] = [message.type(), message.text()];
      if (type === "error" && !/GL Driver Message|GPU stall/.test(text)) problems.push(text);
    });
    page.on("response", (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
    const opened = Date.now();
    await page.goto(site.url);
    const position = () =>
      page.evaluate(() => JSON.stringify((globalThis as Handle).travelMap?.replay.position));
    await page.waitForFunction(() => (globalThis as Handle).travelMap?.replay.position);
    const start = await position();
    await expect.poll(position, { timeout: 5_000 }).not.toBe(start);
    expect(Date.now() - opened, "ms from opening to movement").toBeLessThan(5_000);
    await drawn(page);

    const canvas = page.locator("canvas").first();
    const first = await canvas.screenshot();
    const changed = async () => !first.equals(await canvas.screenshot());
    await expect.poll(changed, { timeout: 10_000 }).toBe(true);
    expect(requests.some((u) => u.endsWith(".png"))).toBe(true); // terrain tiles
    await zoomIn(page);
    const { min, max } = await brightness(page, near);
    expect(max - min, "hills shade the lit ground").toBeGreaterThan(10);
    const outside = requests.filter((u) => !u.startsWith(site.url) && !/^(data|blob):/.test(u));
    expect(outside).toEqual([]);
    expect(problems).toEqual([]);
  });

  it("AC-3: ground midway along a jump stays dark while both ends are lit", async () => {
    const page = await site.browser.newPage();
    const [from, to] = [38.25, 38.8].map((lat) => ({ lon: -109.85, lat }));
    // A 61 km flight, then 30 short hops, so the flight is over within seconds.
    const hops = Array.from({ length: 31 }, (_, i) => ({ ...to!, lon: to!.lon + (i % 2) * 0.02 }));
    const points = [from!, ...hops].map((place, i) => ({ ...place, time: i * 3_600_000 }));
    await routed(page, { points, stops: [] });
    await page.goto(site.url);
    await page.waitForFunction(
      (time) => ((globalThis as Handle).travelMap?.replay.position.time ?? -1) >= time,
      points[1]!.time,
      { timeout: 70_000 },
    );
    await page.evaluate(
      () =>
        void (globalThis as Handle).travelMap!.map.jumpTo({ center: [-109.85, 38.525], zoom: 9 }),
    );
    await drawn(page);
    expect((await brightness(page, [...around(from!), ...around(to!)])).min).toBeGreaterThan(LIT);
    const midway = [38.5, 38.525, 38.55].flatMap((lat) => around({ lon: -109.85, lat }));
    expect((await brightness(page, midway)).max).toBeLessThan(DARK);
    await page.close();
  });

  /** Opens the site with something broken and returns what the alert says. */
  async function alertAfter(breakIt: (page: Page) => Promise<unknown>) {
    const page = await site.browser.newPage();
    await breakIt(page);
    await page.goto(site.url);
    const alert = page.getByRole("alert");
    await alert.waitFor({ state: "visible", timeout: 10_000 });
    const text = await alert.innerText();
    await page.close();
    return text;
  }

  it("AC-6: shows which point makes a journey bad", async () => {
    const bad = points.slice(0, 4).map((p, i) => (i === 2 ? { ...p, lat: 91 } : p));
    const text = await alertAfter((page) => routed(page, { points: bad, stops: [] }));
    expect(text).toContain("Point 3");
  });

  it("AC-6: says why when the journey or the map worker fails to load", async () => {
    for (const [file, reason] of [
      ["**/data/journey.json", /journey.*404/i],
      ["**/*maplibre-gl-worker*", /map worker.*404/i],
    ] as const) {
      const text = await alertAfter((page) =>
        page.route(file, (route) => route.fulfill({ status: 404 })),
      );
      expect(text, file).toMatch(reason);
    }
  });

  it("AC-6: says WebGL 2 is needed when the browser has none", async () => {
    const text = await alertAfter((page) =>
      page.addInitScript(() => {
        const canvas = HTMLCanvasElement.prototype;
        const real = Reflect.get(canvas, "getContext") as (...args: unknown[]) => unknown;
        Reflect.set(canvas, "getContext", function (this: unknown, ...args: unknown[]) {
          return args[0] === "webgl2" ? null : real.apply(this, args);
        });
      }),
    );
    expect(text).toMatch(/needs WebGL 2/);
  });
});
