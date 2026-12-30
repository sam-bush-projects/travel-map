// What the browser tests share: the page's handle, made-up journeys, and how to read the map.
import { readFile } from "node:fs/promises";
import type { JumpToOptions, Map } from "maplibre-gl";
import type { Page } from "playwright-core";
import { expect } from "vitest";
import type { Place } from "../src/domain/geo.js";
import { regionFrom } from "../src/domain/regions.js";
import type { Journey, Point } from "../src/domain/replay.js";

export type Handle = { travelMap?: { map: Map; replay: { position: Point } } };

export const [DARK, LIT] = [60, 180]; // brightness limits: the dark is about 30, clear ground about 240
export const HOUR = 3_600_000;
export const CREDITS = [/OpenStreetMap contributors/, /Overture Maps Foundation/, /TomTom/];
const data = await readFile(new URL("../public/data/journey.json", import.meta.url), "utf8");
export const journey = JSON.parse(data) as Journey;

/** One leg, then 30 short hops at its end, so the leg is over within seconds. */
export const hopped = (from: Place, to: Place) =>
  [from, ...Array.from({ length: 31 }, (_, i) => ({ ...to, lon: to.lon + (i % 2) * 0.02 }))].map(
    (place, i) => ({ ...place, time: i * HOUR }),
  );

/** A 44 km leg running north, and places this far to either side of its middle. */
export const leg = hopped({ lon: -112, lat: 39.1 }, { lon: -112, lat: 39.5 });
export const offLeg = (distance: number) =>
  [39.25, 39.3, 39.35].flatMap((lat) =>
    [-1, 1].map((side) => ({
      lon: -112 + (side * distance) / (111.2 * Math.cos((lat * Math.PI) / 180)),
      lat,
    })),
  );

/** Serves a made-up journey, and made-up landmarks (none unless given). */
export async function routed(
  page: Page,
  journey: unknown,
  landmarks: (Place & { name: string })[] = [],
) {
  const features = landmarks.map(({ name, lon, lat }) => ({
    type: "Feature",
    properties: { name, kind: "peak" },
    geometry: { type: "Point", coordinates: [lon, lat] },
  }));
  // Utah's made-up journey and the world's.
  await page.route(/\/data\/(world\/)?journey\.json$/, (route) => route.fulfill({ json: journey }));
  await page.route("**/data/landmarks.json", (route) =>
    route.fulfill({ json: { type: "FeatureCollection", features } }),
  );
}

/** Waits for a painted frame with all of the map in it. A playing replay has it loaded only then. */
export const drawn = (page: Page) =>
  page.waitForFunction(() => {
    const map = (globalThis as Handle).travelMap?.map;
    if (!map) return false;
    return new Promise<boolean>((done) => {
      const look = () => {
        if (!map.loaded() || !map.areTilesLoaded()) return;
        map.off("render", look);
        done(true);
      };
      map.on("render", look);
      map.triggerRepaint();
    });
  });

/**
 * Takes hold of the map as a visitor does, so the replay stops moving it, then shows this view.
 */
export async function held(page: Page, view: JumpToOptions) {
  await page.waitForFunction(() => (globalThis as Handle).travelMap);
  await page.evaluate((view) => {
    const { map } = (globalThis as Handle).travelMap!;
    map.getCanvasContainer().dispatchEvent(new WheelEvent("wheel"));
    map.jumpTo(view);
  }, view);
}

/** The view of the whole of the page's region. */
export async function regionView(page: Page) {
  await page.waitForFunction(() => (globalThis as Handle).travelMap);
  const { bounds, padding } = regionFrom(new URL(page.url()).search);
  return page.evaluate(
    ([bounds, padding]) => {
      const { map } = (globalThis as Handle).travelMap!;
      const { center, zoom } = map.cameraForBounds(bounds, { padding })!;
      return { center: center!, zoom: zoom! };
    },
    [bounds, padding] as const,
  );
}

/** Takes hold of the map and shows the whole region. */
export const wholeRegion = async (page: Page) => held(page, await regionView(page));

/** The map's own box on the page: anything under or beside it is not the map. */
export const mapBox = (page: Page) =>
  page.evaluate(() => {
    const box = (globalThis as Handle).travelMap!.map.getContainer().getBoundingClientRect();
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  });

/** The map above the credits, as a PNG. */
export const picture = async (page: Page) => {
  const box = await mapBox(page);
  const clip = { ...box, height: box.height - 80 };
  return (await page.screenshot({ clip })).toString("base64");
};

/**
 * Where places are on the map, in its own pixels. The world map shows copies of itself side by
 * side: it is the copy of a place nearest the map's middle that counts.
 */
export const projected = (page: Page, places: Place[]) =>
  page.evaluate(
    (places) =>
      places.map(({ lon, lat }) => {
        const { map } = (globalThis as Handle).travelMap!;
        const copy = lon + 360 * Math.round((map.getCenter().lng - lon) / 360);
        return map.project([copy, lat]);
      }),
    places,
  );

/** Every place is on the map, above the credits and not under the links to the other maps. */
export async function allInView(page: Page, places: Place[]) {
  const map = await mapBox(page);
  const credits = (await page.locator(".maplibregl-ctrl-attrib").boundingBox())!;
  const link = (await page.locator('nav[aria-label="Maps"]').boundingBox())!;
  const points = await projected(page, places);
  const hidden = points.filter((point) => {
    const [x, y] = [map.x + point.x, map.y + point.y];
    const under = x >= link.x && x <= link.x + link.width && y <= link.y + link.height;
    return x < map.x || x > map.x + map.width || y < map.y || y >= credits.y || under;
  });
  expect(hidden, "path points out of view").toEqual([]);
}

/** Lowest and highest brightness (0 to 255) of the places in view, clear of the credits. */
export async function brightness(page: Page, places: Place[], shot?: string) {
  const png = shot ?? (await page.screenshot()).toString("base64");
  const box = await mapBox(page);
  const seen = await page.evaluate(
    async ([png, places, box]) => {
      const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes]));
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
      context.drawImage(image, 0, 0);
      return places
        .map((place) => (globalThis as Handle).travelMap!.map.project(place))
        .filter(({ x, y }) => x > 5 && y > 5 && x < box.width - 5 && y < box.height - 60)
        .map(({ x, y }) => context.getImageData(box.x + x, box.y + y, 1, 1).data)
        .map((pixel) => Math.max(...pixel.slice(0, 3)));
    },
    [png, places, box] as const,
  );
  expect(seen.length).toBeGreaterThan(4);
  return { min: Math.min(...seen), max: Math.max(...seen), count: seen.length };
}

/** Shows or hides layers, and waits until the map has drawn the change. */
export async function setShown(page: Page, ids: string[], shown: boolean) {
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

/** Hides every layer of names and icons. */
export async function hideNames(page: Page) {
  const names = await page.evaluate(() => {
    const { layers } = (globalThis as Handle).travelMap!.map.getStyle();
    return layers.filter((layer) => layer.type === "symbol").map((layer) => layer.id);
  });
  await setShown(page, names, false);
}
