import type { Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Place } from "../src/domain/geo.js";
import { openSite } from "./browser.js";
import { android, HOME_JAPAN, HOME_UTAH } from "./made-up-timeline.js";
import { brightness, DARK, drawn, hideNames, LIT, mapBox, type Handle } from "./page.js";

/** A place this many km east and north of another. */
const move = ({ lon, lat }: Place, east: number, north: number) => ({
  lon: lon + east / 111.2 / Math.cos((lat * Math.PI) / 180),
  lat: lat + north / 111.2,
});

/** 50 km north, a point every 5 km. */
const short = (home: Place) => Array.from({ length: 11 }, (_, i) => move(home, 0, 5 * i));
/** Across most of Utah, inside its outline, in steps of about 40 km. */
const corners = [[-113.5, 37.3], [-112, 39], [-112, 41.7], [-111.5, 40.4], [-109.4, 40.3]] as const; // prettier-ignore
const statewide = corners.slice(1).flatMap(([lon, lat], i) => {
  const [x, y] = corners[i]!;
  const steps = Math.ceil(Math.hypot((lon - x) * 86, (lat - y) * 111) / 40);
  return Array.from({ length: steps + (i === 3 ? 1 : 0) }, (_, k) => ({
    lon: x + ((lon - x) * k) / steps,
    lat: y + ((lat - y) * k) / steps,
  }));
});

/** A made-up Android file: one drive through the places, half an hour from each to the next. */
function drive(places: Place[], start: string) {
  const at = (i: number) => new Date(Date.parse(start) + i * 1_800_000).toISOString();
  const timelinePath = places.map(({ lat, lon }, i) => ({
    point: `${lat.toFixed(5)}°, ${lon.toFixed(5)}°`,
    time: at(i),
  }));
  return android({ startTime: at(0), endTime: at(places.length - 1), timelinePath });
}
const UTAH_FILE = drive(short(HOME_UTAH), "2019-07-04T08:00:00-06:00");

const view = (page: Page) =>
  page.evaluate(() => {
    const { map } = (globalThis as Handle).travelMap!;
    return { ...map.getCenter(), zoom: map.getZoom() };
  });

type View = Awaited<ReturnType<typeof view>>;
function expectSame(a: View, b: View, why: string) {
  for (const key of ["lng", "lat", "zoom"] as const)
    expect(a[key], `${why}: ${key}`).toBeCloseTo(b[key], 6);
}

const slider = (page: Page) => page.getByRole("slider", { name: "Replay position" });
const second = async (page: Page) => Number(await slider(page).inputValue());
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const seek = async (page: Page, to: number) => {
  await slider(page).fill(String(to));
  return view(page);
};

// prettier-ignore
const settled = () => !document.querySelector("#import button:disabled") && /your travel/i.test(document.querySelector('[role="status"]')!.textContent!) && ["clientWidth" as const, "clientHeight" as const].every((side) => document.querySelector("canvas")![side] === document.querySelector("#map")![side]); // the file is dealt with, and the map has taken its box's size
async function choose(page: Page, text: string) {
  const chooser = page.waitForEvent("filechooser");
  await press(page, "Use my Timeline");
  const file = { name: "made-up.json", mimeType: "application/json", buffer: Buffer.from(text) };
  await (await chooser).setFiles(file);
  await page.waitForFunction(settled);
}

/** Opens the site. Returns the zoom that shows the whole region. */
async function open(page: Page, url: string) {
  await page.goto(url);
  const button = page.getByRole("button", { name: "Use my Timeline", exact: true });
  await button.click({ trial: true, timeout: 30_000 });
  return (await view(page)).zoom;
}

/** Every place is on the map, above the credits and not under the link to the other region. */
async function allInView(page: Page, places: Place[]) {
  const map = await mapBox(page);
  const credits = (await page.locator(".maplibregl-ctrl-attrib").boundingBox())!;
  const link = (await page.locator("#other").boundingBox())!;
  const points = await page.evaluate(
    (places) => places.map((p) => (globalThis as Handle).travelMap!.map.project(p)),
    places,
  );
  const hidden = points.filter((point) => {
    const [x, y] = [map.x + point.x, map.y + point.y];
    const under = x >= link.x && x <= link.x + link.width && y <= link.y + link.height;
    return x < map.x || x > map.x + map.width || y < map.y || y >= credits.y || under;
  });
  expect(hidden, "path points out of view").toEqual([]);
}

/** Places on the map's rim, clear of the link. */
async function rim(page: Page) {
  const link = (await page.locator("#other").boundingBox())!;
  const map = await mapBox(page);
  const [right, bottom] = [map.width - 8, map.height - 72];
  const pixels = [0, 0.25, 0.5, 0.75, 1].flatMap((part) => {
    const [x, y] = [8 + part * (right - 8), 8 + part * (bottom - 8)];
    return [[8, y], [right, y], [x, 8], [x, bottom]] as [number, number][]; // prettier-ignore
  });
  const clear = pixels.filter(
    ([x, y]) => map.x + x < link.x - 2 || map.y + y > link.y + link.height + 2,
  );
  return page.evaluate(
    (pixels) =>
      pixels.map((p) => {
        const { lng, lat } = (globalThis as Handle).travelMap!.map.unproject(p);
        return { lon: lng, lat };
      }),
    clear,
  );
}

const middle = async (page: Page) => {
  const box = await mapBox(page);
  return [box.x + box.width / 2, box.y + box.height / 2] as const;
};

/** A visitor's own hand on the map. */
const hands = {
  drag: async (page: Page) => {
    const [x, y] = await middle(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 90, y + 40, { steps: 10 });
    await page.mouse.up();
  },
  wheel: async (page: Page) => {
    await page.mouse.move(...(await middle(page)));
    await page.mouse.wheel(0, 400);
  },
  keyboard: async (page: Page) => {
    await page.locator("canvas").focus();
    await page.keyboard.press("ArrowRight");
  },
  pinch: async (page: Page) => {
    const [x, y] = await middle(page);
    const cdp = await page.context().newCDPSession(page);
    for (let step = 0; step <= 10; step++) {
      const apart = 120 - step * 8;
      await cdp.send("Input.dispatchTouchEvent", {
        type: step ? "touchMove" : "touchStart",
        touchPoints: [-1, 1].map((side) => ({ x: x + side * apart, y, id: side + 1 })),
      });
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  },
};

const atRest = (page: Page) =>
  page.waitForFunction(() => !(globalThis as Handle).travelMap!.map.isMoving());
/** Lets the replay go on by this many seconds, then waits for the hand's glide or zoom to end. */
async function goOn(page: Page, seconds: number) {
  const from = await second(page);
  await expect.poll(() => second(page)).toBeGreaterThan(from + seconds);
  await atRest(page);
}

describe("replay-zoom", () => {
  let site: Awaited<ReturnType<typeof openSite>>;
  beforeAll(async () => {
    site = await openSite();
  });
  afterAll(() => site?.close());

  it.each([
    ["50 km in Utah", 360, 640, "", short(HOME_UTAH), "-06:00"],
    ["50 km in Utah", 1280, 720, "", short(HOME_UTAH), "-06:00"],
    ["50 km in Japan", 360, 640, "?region=japan", short(HOME_JAPAN), "+09:00"],
    ["travel across Utah", 360, 640, "", statewide, "-06:00"],
  ])("AC-3: %s at %ix%i starts close and ends wide", async (_, width, height, at, places, zone) => {
    const page = await site.browser.newPage({ viewport: { width, height } });
    const region = await open(page, site.url + at);
    await choose(page, drive(places, `2019-07-04T06:00:00${zone}`));
    const start = await seek(page, 0);
    expect(start.zoom, "closer than the region").toBeGreaterThan(region + 0.5);
    await drawn(page);
    await hideNames(page);
    const km = places === statewide ? 7 : 1; // about half the clearing distance
    const beside = [-km, 0, km].flatMap((x) => [-km, 0, km].map((y) => move(places[0]!, x, y)));
    await expect.poll(async () => (await brightness(page, beside)).min).toBeGreaterThan(LIT);
    expect((await brightness(page, await rim(page))).max, "the rim").toBeLessThan(DARK);

    expect((await seek(page, 60)).zoom, "wider at the end").toBeLessThan(start.zoom - 0.5);
    await allInView(page, places);
    expectSame(await seek(page, 0), start, "back at the start");
    await page.close();
  });

  it("AC-4: after a drag, wheel, key or pinch the view stays put until play", async () => {
    const size = { width: 360, height: 640 };
    const page = await site.browser.newPage({ viewport: size, hasTouch: true });
    await open(page, site.url);
    await choose(page, UTAH_FILE);
    const followed = await seek(page, 30);
    for (const [name, hand] of Object.entries(hands)) {
      await seek(page, 0);
      await press(page, "Play");
      await goOn(page, 1);
      await hand(page);
      await goOn(page, 1);
      const put = await view(page);
      await goOn(page, 2);
      expectSame(await view(page), put, `${name}: while the replay goes on`);
      await press(page, "Pause");
      expectSame(await view(page), put, `${name}: after pausing`);
      expectSame(await seek(page, 30), put, `${name}: when the slider moves`);
      const moved = Math.abs(put.lng - followed.lng) + Math.abs(put.zoom - followed.zoom);
      expect(moved, `${name} moved the map`).toBeGreaterThan(0.01);
      await press(page, "Play");
      await press(page, "Pause");
      expectSame(await seek(page, 30), followed, `${name}: follows after play`);
    }
    // A change of window size leaves the visitor's zoom alone.
    await hands.wheel(page);
    await expect.poll(async () => (await view(page)).zoom).toBeLessThan(followed.zoom - 0.1);
    await atRest(page);
    const chosen = (await view(page)).zoom;
    await page.setViewportSize({ width: 640, height: 360 });
    await page.waitForFunction(settled);
    await drawn(page);
    expect((await view(page)).zoom, "after a resize").toBeCloseTo(chosen, 6);
    // A file chosen after a move by hand is followed.
    await page.setViewportSize(size);
    await drawn(page);
    await choose(page, UTAH_FILE);
    expectSame(await seek(page, 30), followed, "follows a new file");
    await page.close();
  });

  it("AC-5: with less motion, the view fits all the travel and does not move", async () => {
    const page = await site.browser.newPage({ reducedMotion: "reduce" });
    const region = await open(page, site.url);
    await choose(page, UTAH_FILE);
    const first = await seek(page, 0);
    expect(first.zoom, "closer than the region").toBeGreaterThan(region + 0.5);
    for (const to of [0, 30, 60]) {
      expectSame(await seek(page, to), first, `at ${to}`);
      await allInView(page, short(HOME_UTAH));
    }
    await page.close();
  });
});
