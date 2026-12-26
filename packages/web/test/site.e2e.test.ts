import { readFile } from "node:fs/promises";
import type { Map } from "maplibre-gl";
import type { Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { kmToLeg, type Place } from "../src/domain/geo.js";
import type { Journey, Point } from "../src/domain/replay.js";
import { openSite } from "./browser.js";

type Handle = { travelMap?: { map: Map; replay: { position: Point } } };

const [DARK, LIT] = [60, 180]; // brightness limits: the dark is about 30, clear ground about 240
const data = await readFile(new URL("../public/data/journey.json", import.meta.url), "utf8");
const { points } = JSON.parse(data) as Journey;
// Distance to the path, where a jump counts only for where it lands.
const km = (place: Place, path: Place[]) =>
  Math.min(
    ...path.map((b, i) => {
      const a = path[i - 1] ?? b;
      return kmToLeg(place, kmToLeg(a, b, b) > 50 ? b : a, b);
    }),
  );
// A grid of places over Utah, all 30 km or more from the whole path.
const away = Array.from({ length: 400 }, (_, i) => i)
  .map((i) => ({ lon: -113.9 + (i % 20) * 0.24, lat: 37.1 + Math.floor(i / 20) * 0.24 }))
  .filter((place) => km(place, points) > 30);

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

/** Serves a made-up journey, and made-up landmarks (none unless given). */
async function routed(page: Page, journey: unknown, landmarks: (Place & { name: string })[] = []) {
  const features = landmarks.map(({ name, lon, lat }) => ({
    type: "Feature",
    properties: { name, kind: "peak" },
    geometry: { type: "Point", coordinates: [lon, lat] },
  }));
  await page.route("**/data/journey.json", (route) => route.fulfill({ json: journey }));
  await page.route("**/data/landmarks.json", (route) =>
    route.fulfill({ json: { type: "FeatureCollection", features } }),
  );
}

/** One leg, then 30 short hops at its end, so the leg is over within seconds. */
const hopped = (from: Place, to: Place) =>
  [from, ...Array.from({ length: 31 }, (_, i) => ({ ...to, lon: to.lon + (i % 2) * 0.02 }))].map(
    (place, i) => ({ ...place, time: i * 3_600_000 }),
  );

/** A 44 km leg running north, and places this far to either side of its middle. */
const leg = hopped({ lon: -112, lat: 39.1 }, { lon: -112, lat: 39.5 });
const offLeg = (distance: number) =>
  [39.25, 39.3, 39.35].flatMap((lat) =>
    [-1, 1].map((side) => ({
      lon: -112 + (side * distance) / (111.2 * Math.cos((lat * Math.PI) / 180)),
      lat,
    })),
  );

/** Replays a made-up journey past its first leg, then looks there with the names hidden. */
async function replayed(
  page: Page,
  url: string,
  points: Point[],
  center: [number, number],
  zoom: number,
) {
  await routed(page, { points, stops: [] });
  await page.goto(url);
  await page.waitForFunction(
    (time) => ((globalThis as Handle).travelMap?.replay.position.time ?? -1) >= time,
    points[1]!.time,
    { timeout: 70_000 },
  );
  await page.evaluate((view) => void (globalThis as Handle).travelMap!.map.jumpTo(view), {
    center,
    zoom,
  });
  await drawn(page);
  const names = await page.evaluate(() => {
    const { layers } = (globalThis as Handle).travelMap!.map.getStyle();
    return layers.filter((layer) => layer.type === "symbol").map((layer) => layer.id);
  });
  await setShown(page, names, false);
}

/** Shows or hides layers, and waits until the map has drawn the change. */
async function setShown(page: Page, ids: string[], shown: boolean) {
  await page.evaluate(
    async ([ids, value]) => {
      const { map } = (globalThis as Handle).travelMap!;
      for (const id of ids) map.setLayoutProperty(id, "visibility", value);
      for (let frame = 0; frame < 2; frame++)
        await new Promise((done) => void (map.once("render", done), map.triggerRepaint()));
    },
    [ids, shown ? "visible" : "none"] as const,
  );
  await drawn(page);
}

/** The map above the credits, as a PNG. */
const picture = async (page: Page) =>
  (await page.screenshot({ clip: { x: 0, y: 0, width: 1280, height: 640 } })).toString("base64");

/** How strongly the icon at each place shows: how much the pixels change without the icons. */
async function strength(page: Page, places: Place[]) {
  const shot = async () => (await page.screenshot()).toString("base64");
  const shown = await shot();
  await setShown(page, ["icons"], false);
  const hidden = await shot();
  await setShown(page, ["icons"], true);
  return page.evaluate(
    async ([pngs, places]) => {
      const [a, b] = await Promise.all(
        pngs.map(async (png) => {
          const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
          const image = await createImageBitmap(new Blob([bytes]));
          const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
          context.drawImage(image, 0, 0);
          return context;
        }),
      );
      return places.map((place) => {
        const { x, y } = (globalThis as Handle).travelMap!.map.project(place);
        const [with_, without] = [a!, b!].map((c) => c.getImageData(x - 24, y - 24, 48, 48).data);
        return with_!.reduce((total, value, i) => total + Math.abs(value - without![i]!), 0);
      });
    },
    [[shown, hidden], places] as const,
  );
}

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

  it("AC-7: opens dark, from the first paint and while map data downloads", async () => {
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
    await page.route("**/data/*.json", async (route) => {
      if (!route.request().url().endsWith("journey.json"))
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

  it("AC-4: the drawn map is lit 10 km from the path, dark 30 km away, with its edge at 15 to 25 km", async () => {
    const page = await site.browser.newPage();
    await replayed(page, site.url, leg, [-112, 39.3], 9);
    for (const distance of [10, 14.2])
      expect((await brightness(page, offLeg(distance))).min, `${distance} km`).toBeGreaterThan(LIT);
    for (const distance of [25.8, 30])
      expect((await brightness(page, offLeg(distance))).max, `${distance} km`).toBeLessThan(DARK);
    await page.close();
  });

  it("AC-7: the dark comes back after the browser drops the graphics", async () => {
    const page = await site.browser.newPage();
    await replayed(page, site.url, leg, [-112, 39.3], 9);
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
    const lit = async () => (await brightness(page, offLeg(10))).min;
    await expect.poll(lit, { timeout: 10_000 }).toBeGreaterThan(LIT);
    const dark = async () => (await brightness(page, offLeg(30))).max;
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
    for (const name of ["state", "parks", "water", "roads", "towns", "landmarks"])
      expect(requests).toContain(`${site.url}data/${name}.json`);
    await page.evaluate(
      (center) => void (globalThis as Handle).travelMap!.map.jumpTo({ center, zoom: 9 }),
      points[0]!,
    );
    await drawn(page);
    const outside = requests.filter((u) => !u.startsWith(site.url) && !/^(data|blob):/.test(u));
    expect(outside).toEqual([]);
    expect(problems).toEqual([]);
  });

  it("AC-3: ground midway along a jump stays dark while both ends are lit beside a faint arc", async () => {
    const page = await site.browser.newPage();
    // A 122 km flight.
    const [from, to] = [38.2, 39.3].map((lat) => ({ lon: -112, lat }));
    await replayed(page, site.url, hopped(from!, to!), [-112, 38.75], 8);
    expect((await brightness(page, [...around(from!), ...around(to!)])).min).toBeGreaterThan(LIT);
    const midway = [38.7, 38.75, 38.8].flatMap((lat) => around({ lon: -112, lat }));
    expect((await brightness(page, midway)).max).toBeLessThan(DARK);
    // The arc bows west. These are corners of its straight pieces, away from both ends.
    const arc = [8, 9, 10, 11, 12, 13, 14, 15, 16].map((k) => {
      const [t, rise] = [k / 24, to!.lat - from!.lat];
      return { lon: from!.lon - 0.6 * t * (1 - t) * rise, lat: from!.lat + t * rise };
    });
    const beside = arc.flatMap(({ lon, lat }) => [-1, 1].map((x) => ({ lon: lon + x / 40, lat })));
    const faint = (await brightness(page, arc)).min;
    expect(faint).toBeGreaterThan((await brightness(page, beside)).max + 15);
    await page.close();
  });

  /** Opens the site with something broken and returns what the alert says. */
  async function alertAfter(
    breakIt: (page: Page) => Promise<unknown>,
    then?: (page: Page) => Promise<unknown>,
  ) {
    const page = await site.browser.newPage();
    await breakIt(page);
    await page.goto(site.url);
    const alert = page.getByRole("alert");
    await alert.waitFor({ state: "visible", timeout: 10_000 });
    const text = await alert.innerText();
    await then?.(page);
    await page.close();
    return text;
  }

  it("AC-5: icons show faintly above the dark, and brighter once the path reaches them", async () => {
    const page = await site.browser.newPage();
    // Twelve hops at the start, a 44 km leg north, then hops until hour 30.
    const made = Array.from({ length: 31 }, (_, i) => ({
      time: i * 3_600_000,
      lon: -112 + (i % 2) * 0.02,
      lat: i < 12 ? 39.1 : 39.5,
    }));
    const stop = { lon: -112, lat: 39.5 };
    const near = { name: "Near Peak", lon: -111.9, lat: 39.5 };
    const far = { name: "Far Peak", lon: -111.5, lat: 39.5 }; // 43 km from the path
    const stops = [{ ...stop, start: made[12]!.time, end: made[14]!.time, label: "Made-up stop" }];
    await routed(page, { points: made, stops }, [near, far]);
    await page.goto(site.url);
    await page.waitForFunction(() => (globalThis as Handle).travelMap);
    await page.evaluate(
      () => void (globalThis as Handle).travelMap!.map.jumpTo({ center: [-111.8, 39.5], zoom: 9 }),
    );
    await drawn(page);
    const { order, names } = await page.evaluate(() => {
      const { map } = (globalThis as Handle).travelMap!;
      const symbols = map.getStyle().layers.filter((l) => l.type === "symbol");
      return { order: map.getLayersOrder(), names: symbols.map((l) => l.id) };
    });
    expect(order.slice(-2)).toEqual(["overlay", "icons"]);
    await setShown(
      page,
      names.filter((id) => id !== "icons"),
      false,
    );
    const places = [stop, near, far];
    for (const seen of await strength(page, places))
      expect(seen, "over the dark").toBeGreaterThan(0);
    await setShown(page, ["overlay"], false); // the same ground under both looks
    const before = await strength(page, places);
    const time = () => page.evaluate(() => (globalThis as Handle).travelMap!.replay.position.time);
    expect(await time(), "still before the leg").toBeLessThan(made[11]!.time);
    await expect.poll(time, { timeout: 70_000 }).toBeGreaterThan(made[13]!.time);
    const after = await strength(page, places);
    const gain = after.map((value, i) => value / before[i]!);
    expect(gain[0], "the stop").toBeGreaterThan(1.5);
    expect(gain[1], "the reached landmark").toBeGreaterThan(1.5);
    expect(gain[2], "the landmark never reached").toBeLessThan(1.2);
    await page.close();
  });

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

  it("AC-6: says why when the dark layer's shader fails to link", async () => {
    const text = await alertAfter((page) =>
      page.addInitScript(() => {
        const gl = WebGL2RenderingContext.prototype;
        const real = gl.getProgramParameter;
        gl.getProgramParameter = function (program, name) {
          const ours = this.getAttachedShaders(program)?.some((shader) =>
            this.getShaderSource(shader)?.includes("uniform vec4 edges;"),
          );
          return ours && name === this.LINK_STATUS ? false : real.call(this, program, name);
        };
      }),
    );
    expect(text).toMatch(/could not draw the map/);
  });

  it("AC-8: draws the state border, water, parks, roads and town names, all under the dark", async () => {
    const page = await site.browser.newPage();
    await page.goto(site.url);
    await page.waitForFunction(() => (globalThis as Handle).travelMap);
    await drawn(page);
    const { order, layers } = await page.evaluate(() => {
      const { map } = (globalThis as Handle).travelMap!;
      return { order: map.getLayersOrder(), layers: map.getStyle().layers };
    });
    expect(order.slice(-2)).toEqual(["overlay", "icons"]);
    await setShown(page, ["overlay", "icons"], false); // no dark and no movement: a still picture
    const full = await picture(page);
    expect(await picture(page), "a still picture").toBe(full);
    for (const source of ["state", "water", "parks", "roads", "towns"]) {
      const ids = layers.flatMap((l) => ("source" in l && l.source === source ? [l.id] : []));
      expect(ids, `layers of ${source}`).not.toEqual([]);
      await setShown(page, ids, false);
      expect(await picture(page), `pixels from ${source}`).not.toBe(full);
      await setShown(page, ids, true);
    }
    await page.close();
  });

  it("AC-8: shows the map data credits on narrow and wide screens", async () => {
    for (const width of [360, 1280]) {
      const page = await site.browser.newPage({ viewport: { width, height: 720 } });
      await page.goto(site.url);
      await page.waitForFunction(() => (globalThis as Handle).travelMap);
      await drawn(page);
      for (const name of [/OpenStreetMap contributors/, /Overture Maps Foundation/, /TomTom/]) {
        const credit = page.getByText(name).last();
        const box = (await credit.isVisible()) ? await credit.boundingBox() : null;
        const { x, y, width: wide, height } = box ?? { x: -1, y: -1, width: 0, height: 0 };
        const inside = x >= 0 && y >= 0 && x + wide <= width && y + height <= 720;
        expect(inside, `${name} shown in full at ${width} px`).toBe(true);
      }
      expect(await page.getByText(/USGS/).count()).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.close();
    }
  });

  it("AC-8: says part of the map is missing, and carries on replaying", async () => {
    for (const file of ["**/data/water.json", "**/data/roads.json", "**/data/landmarks.json"]) {
      const text = await alertAfter(
        (page) => page.route(file, (route) => route.fulfill({ status: 404 })),
        async (page) => {
          const position = () =>
            page.evaluate(() => JSON.stringify((globalThis as Handle).travelMap?.replay.position));
          const before = await position();
          await expect.poll(position, { timeout: 5_000 }).not.toBe(before);
        },
      );
      expect(text, file).toMatch(/part of the map could not be loaded/i);
    }
  });
});
