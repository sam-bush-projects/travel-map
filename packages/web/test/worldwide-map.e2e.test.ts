import type { Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { kmBetween, kmPerUnit, type Place } from "../src/domain/geo.js";
import { clearness } from "../src/domain/reveal.js";
import { JAPAN_KM } from "../src/domain/rules.js";
import { openSite } from "./browser.js";
import {
  acrossThePacific,
  android,
  CALIFORNIA,
  FIJI_DRIVE,
  fijiDrive,
  FOUR_PLACES,
  fourContinents,
  HOME_JAPAN,
  north,
  path,
} from "./made-up-timeline.js";
import {
  allInView,
  CREDITS,
  DARK,
  drawn,
  held,
  HOUR,
  LIT,
  mapBox,
  picture,
  projected,
  routed,
  setShown,
  type Handle,
} from "./page.js";

const MAP_FILE = "data/world/world.pmtiles";
const local = (url: string) => /^(blob|data):/.test(url);

/** Legs of 44 km, too short to be jumps: north at the equator and at 65° north. */
const NORTHWARD = [0, 65].map((lat) => [
  { lon: 0, lat: lat - 0.2 },
  { lon: 0, lat: lat + 0.2 },
]);
/** A straight path of 350 km running north-east across the equator, in eight legs. */
const DIAGONAL = Array.from({ length: 9 }, (_, i) => ({
  lon: 30 + (i - 4) * 0.28,
  lat: (i - 4) * 0.28,
}));
/** The two legs, the diagonal and places far apart, so that the travel spans the world. */
const SPREAD = {
  points: [...NORTHWARD.flat(), ...DIAGONAL, { lon: 170, lat: -40 }, { lon: -170, lat: -40 }].map(
    (place, i) => ({ ...place, time: i * HOUR }),
  ),
  stops: [],
};

/** Every point of a made-up file's paths. */
function pathOf(file: string): Place[] {
  const { semanticSegments } = JSON.parse(file) as {
    semanticSegments: { timelinePath: { point: string }[] }[];
  };
  return semanticSegments.flatMap(({ timelinePath }) =>
    timelinePath.map(({ point }) => {
      const [lat, lon] = point.split(",").map((part) => Number.parseFloat(part));
      return { lon: lon!, lat: lat! };
    }),
  );
}

/** Leaves only the one colour of the ground, and the dark with its clearing over it. */
async function bare(page: Page) {
  const ids = await page.evaluate(() => {
    const { layers } = (globalThis as Handle).travelMap!.map.getStyle();
    return layers.filter((layer) => layer.type !== "background").map((layer) => layer.id);
  });
  await setShown(page, ids, false);
}

/**
 * One screenshot of the map, as the brightness (0 to 255) of each of its pixels. Pixel `x`, `y`
 * has its middle at `x + 0.5`, `y + 0.5` on the map. Off the map it is NaN.
 */
async function shades(page: Page) {
  const png = (await page.screenshot()).toString("base64");
  const box = await mapBox(page);
  const [width, height] = [Math.floor(box.width), Math.floor(box.height)];
  const grey = await page.evaluate(
    async ([png, x, y, width, height]) => {
      const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes]));
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(x, y, width, height);
      let text = "";
      for (let i = 0; i < data.length; i += 4)
        text += String.fromCharCode(Math.max(data[i]!, data[i + 1]!, data[i + 2]!));
      return btoa(text);
    },
    [png, box.x, box.y, width, height] as const,
  );
  const values = Buffer.from(grey, "base64");
  const at = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height ? values[y * width + x]! : NaN;
  return { at, width, height };
}

/**
 * Which places are not clear 10 px to the west and to the east, on a bare map. Clear ground is
 * about 234, and the dark about 30.
 */
async function dimBeside(page: Page, places: Place[]) {
  const shot = await shades(page);
  const middles = await projected(page, places);
  return middles.flatMap(({ x, y }, place) => {
    // The pixels farthest out whose middles are no more than 10 px from the path.
    const sides = [Math.ceil(x - 10.5), Math.floor(x + 9.5)];
    return sides.flatMap((side, i) => {
      const value = shot.at(side, Math.floor(y));
      return value > 220 ? [] : [`place ${place + 1}, ${["west", "east"][i]}: ${value}`];
    });
  });
}

/** The brightness of a bare map at each place. NaN when it is off the map. */
async function brightAt(page: Page, places: Place[]) {
  const shot = await shades(page);
  const points = await projected(page, places);
  return points.map(({ x, y }) => shot.at(Math.floor(x), Math.floor(y)));
}

/** The ground covered by one pixel of the map at this latitude and zoom. */
const kmPerPixel = (lat: number, zoom: number) => kmPerUnit(lat) / (512 * 2 ** zoom);

/**
 * How far to the west and to the east of a northward leg the ground is half bright, in km: the
 * mean over five rows about the leg's middle.
 */
async function halfBright(page: Page, lat: number) {
  const zoom = 7;
  await held(page, { center: [0, lat], zoom });
  await drawn(page);
  const shot = await shades(page);
  const [middle] = await projected(page, [{ lon: 0, lat }]);
  const km = kmPerPixel(lat, zoom);
  return [-1, 1].map((side) => {
    const found = [-12, -6, 0, 6, 12].map((down) => {
      const y = Math.floor(middle!.y) + down;
      /** The pixel this far from the leg, and how far its middle really is. */
      const sample = (pixels: number) => {
        const x = Math.floor(middle!.x + side * pixels);
        return { value: shot.at(x, y), far: Math.abs(x + 0.5 - middle!.x) };
      };
      const [lit, dark] = [sample(10 / km).value, sample(80 / km).value];
      const half = (lit + dark) / 2;
      expect.soft(lit, `clear ground 10 km from the leg at ${lat}°`).toBeGreaterThan(LIT);
      let before = sample(10 / km);
      for (let pixels = 10 / km + 1; pixels <= 80 / km; pixels++) {
        const next = sample(pixels);
        if (next.value < half) {
          const part = (before.value - half) / (before.value - next.value);
          return (before.far + part * (next.far - before.far)) * km;
        }
        before = next;
      }
      return Infinity; // still bright 80 km away
    });
    return found.reduce((a, b) => a + b) / found.length;
  });
}

/** The least-squares cubic through the points, as a function. */
function cubic(points: [number, number][]) {
  const rows = Array.from({ length: 4 }, (_, i) => [
    ...Array.from({ length: 4 }, (_, j) => points.reduce((s, [x]) => s + x ** (i + j), 0)),
    points.reduce((s, [x, y]) => s + y * x ** i, 0),
  ]);
  for (let i = 0; i < 4; i++)
    for (let k = 0; k < 4; k++) {
      if (k === i) continue;
      const times = rows[k]![i]! / rows[i]![i]!;
      rows[k] = rows[k]!.map((v, j) => v - times * rows[i]![j]!);
    }
  return (x: number) => rows.reduce((s, row, i) => s + (row[4]! / row[i]!) * x ** i, 0);
}

/**
 * How much the brightness varies along the diagonal's half-bright line, on its south-east side,
 * away from its ends. Every pixel within 1.5 px of the line is taken from one screenshot, and
 * the part that its own distance from the path explains is taken out: an edge without steps
 * leaves little more than the rounding to whole levels of brightness.
 */
async function unevenness(page: Page, zoom: number) {
  const aside = (52.5 / 111.3) * Math.SQRT1_2; // degrees east and south, to the half-bright line
  await held(page, { center: [30 + aside, -aside], zoom });
  await drawn(page);
  const shot = await shades(page);
  const [from, to] = await projected(page, [DIAGONAL[0]!, DIAGONAL.at(-1)!]);
  const length = Math.hypot(to!.x - from!.x, to!.y - from!.y);
  const [ux, uy] = [(to!.x - from!.x) / length, (to!.y - from!.y) / length];
  const [nx, ny] = [-uy, ux]; // down and to the right
  const km = kmPerPixel(0, zoom);

  const atMiddle = (far: number) =>
    shot.at(
      Math.floor((from!.x + to!.x) / 2 + nx * far),
      Math.floor((from!.y + to!.y) / 2 + ny * far),
    );
  const [near, out] = [Math.max(8, 20 / km), Math.max(40, 80 / km)];
  const half = (atMiddle(near) + atMiddle(out)) / 2;
  let line = near;
  while (line < out && atMiddle(line) >= half) line += 0.5;
  expect(line, `a half-bright point at zoom ${zoom}`).toBeLessThan(out);

  const band: [number, number][] = []; // pixels from the line, and brightness
  for (let y = 0; y < shot.height - 60; y++)
    for (let x = 0; x < shot.width; x++) {
      const [dx, dy] = [x + 0.5 - from!.x, y + 0.5 - from!.y];
      const along = (dx * ux + dy * uy) / length;
      const off = dx * nx + dy * ny - line;
      const underLink = y < 64 && x > shot.width - 180;
      if (along > 0.15 && along < 0.85 && Math.abs(off) <= 1.5 && !underLink)
        band.push([off, shot.at(x, y)]);
    }
  expect(band.length, `pixels along the line at zoom ${zoom}`).toBeGreaterThan(100);
  const smooth = cubic(band);
  const left = band.map(([off, value]) => value - smooth(off));
  return left.reduce((a, b) => Math.max(a, b)) - left.reduce((a, b) => Math.min(a, b));
}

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

  /** Where the path's head is at each tenth of a second, as the replay is sought to it. */
  const sought = (page: Page) =>
    page.evaluate(() => {
      const slider = document.querySelector<HTMLInputElement>("#controls input")!;
      return Array.from({ length: 601 }, (_, i) => {
        slider.value = String(i / 10);
        slider.dispatchEvent(new Event("input"));
        return (globalThis as Handle).travelMap!.replay.position;
      });
    });

  /** Whether the replay, sought from end to end, comes within 50 km of each place. */
  const replayed = async (page: Page, places: Place[]) => {
    const seen = await sought(page);
    return places.map((place) => seen.some((p) => kmBetween(p, place) < 50));
  };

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

  it("AC-4: goes to each place in turn, then shows all four", async () => {
    const { page, problems, button, status, ready } = await opened();
    await ready();
    await drawn(page);
    const chooser = page.waitForEvent("filechooser");
    await button.click();
    const file = fourContinents();
    const buffer = Buffer.from(file);
    await (await chooser).setFiles({ name: "made-up.json", mimeType: "application/json", buffer });
    await expect.poll(() => status.innerText()).toMatch(/^Your travel: 8 days\./);

    const seen = await sought(page);
    const slider = page.getByRole("slider", { name: "Replay position" });
    for (const [i, place] of FOUR_PLACES.entries()) {
      const there = seen.flatMap((p, tenth) => (kmBetween(p, place) < 50 ? [tenth] : []));
      const middle = Math.round((there[0]! + there.at(-1)!) / 2) / 10;
      await slider.fill(String(middle));
      await drawn(page);
      const { shown, west, south, east, north } = await page.evaluate(
        (places) => {
          const { map } = (globalThis as Handle).travelMap!;
          const bounds = map.getBounds();
          const { lng } = map.getCenter();
          return {
            // The copy of each place nearest the middle of the map.
            shown: places.map(({ lon, lat }) =>
              bounds.contains([lon + 360 * Math.round((lng - lon) / 360), lat]),
            ),
            west: bounds.getWest(),
            south: bounds.getSouth(),
            east: bounds.getEast(),
            north: bounds.getNorth(),
          };
        },
        [...FOUR_PLACES],
      );
      expect(shown, `places in view at second ${middle}`).toEqual(
        FOUR_PLACES.map((_, j) => j === i),
      );
      // The paths are 11 km long, so the clearing is small and the view close. A clearing
      // fitted to the whole travel would be 40 km, and the view at least 320 km.
      const [lon, lat] = [(west + east) / 2, (south + north) / 2];
      const narrower = Math.min(
        kmBetween({ lon: west, lat }, { lon: east, lat }),
        kmBetween({ lon, lat: south }, { lon, lat: north }),
      );
      expect(narrower, `km across the view at second ${middle}`).toBeLessThan(100);
    }
    await slider.fill("60");
    await drawn(page);
    await allInView(page, pathOf(file));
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

  it("AC-7: clears the same distance at the equator and at 65° north, with no steps", async () => {
    const viewport = { width: 800, height: 600 };
    // With less motion the replay is at its end at once, with the whole path cleared.
    const page = await site.browser.newPage({ viewport, reducedMotion: "reduce" });
    await routed(page, SPREAD);
    await page.goto(`${site.url}?region=world`);
    const button = page.getByRole("button", { name: "Use my Timeline", exact: true });
    await button.click({ trial: true, timeout: 30_000 });
    await bare(page);

    // The world has these distances until a file is chosen.
    const expected = (JAPAN_KM.clear + JAPAN_KM.edge) / 2;
    expect(clearness(expected, JAPAN_KM)).toBe(0.5);
    const reach: number[] = [];
    for (const lat of [0, 65]) {
      const sides = await halfBright(page, lat);
      sides.forEach((km, i) => {
        const where = `km to half bright, ${["west", "east"][i]} of the leg at ${lat}°`;
        expect.soft(km, where).toBeGreaterThan(expected * 0.95);
        expect.soft(km, where).toBeLessThan(expected * 1.05);
      });
      reach.push(...sides);
    }
    expect
      .soft(Math.max(...reach) / Math.min(...reach), "farthest over nearest")
      .toBeLessThan(1.05);

    for (const zoom of [4, 7, 9]) {
      const spread = await unevenness(page, zoom);
      expect
        .soft(spread, `unevenness along the half-bright line at zoom ${zoom}`)
        .toBeLessThanOrEqual(10);
    }
    await page.close();
  });

  /** Eight places round the world: 312° of longitude, its widest gap the 48° over the Pacific. */
  const ROUND = [
    { lon: -156, lat: 20 }, // Hawaii
    { lon: -111, lat: 39 }, // Utah
    { lon: -67, lat: 45 }, // Maine
    { lon: -22, lat: 64 }, // Iceland
    { lon: 22, lat: -33 }, // South Africa
    { lon: 67, lat: 25 }, // Pakistan
    { lon: 111, lat: 0 }, // Borneo
    { lon: 156, lat: -7 }, // Solomon Islands
  ];
  const roundTheWorld = () =>
    android(...ROUND.map((at, i) => path(`2019-0${i + 1}-01T12:00:00Z`, at)));
  const onFour = { travel: "four continents", places: FOUR_PLACES, made: fourContinents };
  const allRound = { travel: "all round the world", places: ROUND, made: roundTheWorld };

  it.each([
    { ...onFour, width: 360, height: 640 },
    { ...onFour, width: 1280, height: 720 },
    { ...allRound, width: 360, height: 640 },
  ])(
    "AC-8: at $width by $height, $travel ends all in view with at least 10 px of it clear",
    async ({ width, height, places, made }) => {
      const page = await site.browser.newPage({ viewport: { width, height } });
      await page.goto(`${site.url}?region=world`);
      const button = page.getByRole("button", { name: "Use my Timeline", exact: true });
      await button.click({ trial: true, timeout: 30_000 });
      const chooser = page.waitForEvent("filechooser");
      await button.click();
      const file = made();
      const buffer = Buffer.from(file);
      await (
        await chooser
      ).setFiles({ name: "made-up.json", mimeType: "application/json", buffer });
      await expect
        .poll(() => page.locator('[role="status"]').innerText())
        .toMatch(/^Your travel: 8 days\./);
      await page.getByRole("slider", { name: "Replay position" }).fill("60");
      await drawn(page);
      await allInView(page, pathOf(file));

      await bare(page);
      // The middle of each path, which runs north from its place.
      const middles = places.map(({ lon, lat }) => ({ lon, lat: lat + 0.05 }));
      expect(await dimBeside(page, middles), "not clear 10 px from the path").toEqual([]);
      await page.close();
    },
  );

  /** The world map with a made-up file chosen. The browser's own zone is neither of the travel's. */
  async function chosen(file: string, days: RegExp) {
    const viewport = { width: 800, height: 600 };
    const page = await site.browser.newPage({ viewport, timezoneId: "Europe/Paris" });
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto(`${site.url}?region=world`);
    const button = page.getByRole("button", { name: "Use my Timeline", exact: true });
    await button.click({ trial: true, timeout: 30_000 });
    const chooser = page.waitForEvent("filechooser");
    await button.click();
    const buffer = Buffer.from(file);
    await (await chooser).setFiles({ name: "made-up.json", mimeType: "application/json", buffer });
    await expect.poll(() => page.locator('[role="status"]').innerText()).toMatch(days);
    return { page, problems };
  }

  const toEnd = async (page: Page) => {
    await page.getByRole("slider", { name: "Replay position" }).fill("60");
    await drawn(page);
  };

  it("AC-9: shows the local date of the travel on each side of the Pacific", async () => {
    const { page, problems } = await chosen(acrossThePacific(), /^Your travel: 2 days\./);
    const seen = await page.evaluate(() => {
      const slider = document.querySelector<HTMLInputElement>("#controls input")!;
      const date = document.querySelector<HTMLOutputElement>("#controls output")!;
      return Array.from({ length: 601 }, (_, i) => {
        slider.value = String(i / 10);
        slider.dispatchEvent(new Event("input"));
        return { ...(globalThis as Handle).travelMap!.replay.position, date: date.value };
      });
    });
    const at = (place: Place) => [
      ...new Set(seen.filter((p) => kmBetween(p, place) < 200).map((p) => p.date)),
    ];
    expect(at(CALIFORNIA)).toEqual(["Feb 28, 2019"]);
    expect(at(HOME_JAPAN)).toEqual(["Mar 2, 2019"]);
    expect(problems).toEqual([]);
    await page.close();
  });

  it("AC-10: ends with Japan and California in view together across the Pacific, both clear", async () => {
    const { page, problems } = await chosen(acrossThePacific(), /^Your travel: /);
    await toEnd(page);
    const travel = [...north(HOME_JAPAN), ...north(CALIFORNIA)];
    await allInView(page, travel);

    const pacific = { lon: 180, lat: 38 };
    const [japan, middle, california, atlantic] = await projected(page, [
      HOME_JAPAN,
      pacific,
      CALIFORNIA,
      { lon: -30, lat: 38 },
    ]);
    expect(japan!.x, "Japan is west of the Pacific's middle").toBeLessThan(middle!.x);
    expect(middle!.x, "California is east of it").toBeLessThan(california!.x);
    const { width } = await mapBox(page);
    expect(atlantic!.x < 0 || atlantic!.x > width, "the Atlantic is out of view").toBe(true);

    await bare(page);
    const middles = [north(HOME_JAPAN)[1]!, north(CALIFORNIA)[1]!];
    expect(await dimBeside(page, middles), "not clear 10 px from the path").toEqual([]);
    for (const value of await brightAt(page, [pacific]))
      expect(value, "dark between them").toBeLessThan(DARK);
    expect(problems).toEqual([]);
    await page.close();
  });

  it("AC-10: clears both sides of the date line along a drive in Fiji, seen close", async () => {
    const { page, problems } = await chosen(fijiDrive(), /^Your travel: 1 day\./);
    await toEnd(page);
    await allInView(page, FIJI_DRIVE);
    const { west, east, lat } = await page.evaluate(() => {
      const { map } = (globalThis as Handle).travelMap!;
      const bounds = map.getBounds();
      return { west: bounds.getWest(), east: bounds.getEast(), lat: map.getCenter().lat };
    });
    const across = kmBetween({ lon: west, lat }, { lon: east, lat });
    expect(across, "km across the view").toBeLessThan(100);

    await bare(page);
    // Half a km each side of the line, and the whole drive, on it and 10 px north and south.
    const along = [179.995, -179.995].map((lon) => ({ lon, lat: -16.8 }));
    const places = [...along, ...FIJI_DRIVE];
    const shot = await shades(page);
    const dim = (await projected(page, places)).flatMap(({ x, y }, i) =>
      [-10, 0, 10].flatMap((down) => {
        const value = shot.at(Math.floor(x), Math.floor(y + down));
        return value > 220 ? [] : [`${places[i]!.lon}, ${down} px down: ${value}`];
      }),
    );
    expect(dim, "not clear along the drive").toEqual([]);
    // 10 km north of the line it is still dark, on both sides.
    const off = along.map(({ lon, lat }) => ({ lon, lat: lat + 0.09 }));
    for (const value of await brightAt(page, off))
      expect(value, "dark away from the drive").toBeLessThan(DARK);
    expect(problems).toEqual([]);
    await page.close();
  });

  it.each([
    [360, 640],
    [1280, 720],
  ])(
    "AC-11: at %i by %i, the site's address plays the world, with links",
    async (width, height) => {
      const page = await site.browser.newPage({ viewport: { width, height } });
      const requests: string[] = [];
      page.on("request", (request) => requests.push(request.url()));
      const button = page.getByRole("button", { name: "Use my Timeline", exact: true });
      const only = /only[^.]*Utah and Japan/i;
      /** Opens a map's page: what its links say and lead to. All of them are easy to tap. */
      async function links(search: string) {
        await page.goto(`${site.url}${search}`);
        await button.click({ trial: true, timeout: 30_000 });
        const found: Record<string, string> = {};
        for (const link of await page
          .getByRole("navigation", { name: "Maps" })
          .locator("a")
          .all()) {
          const box = (await link.boundingBox())!;
          expect(box.height, "height of a link").toBeGreaterThanOrEqual(44);
          expect(box.x, "no wider than 172 px").toBeGreaterThanOrEqual(width - 180);
          expect(box.x + box.width).toBeLessThanOrEqual(width);
          expect(box.y + box.height, "no lower than 64 px").toBeLessThanOrEqual(64);
          found[await link.innerText()] = (await link.getAttribute("href"))!;
        }
        expect(await page.locator("body").innerText()).not.toMatch(only);
        expect((await mapBox(page)).height).toBeGreaterThanOrEqual(height / 2);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        return found;
      }
      const [utah, japan] = ["./?region=utah", "./?region=japan"];

      expect(await links("")).toEqual({ Utah: utah, Japan: japan });
      expect(await page.title()).toBe("travel-map: a replay across the world");
      expect(await page.locator('[role="status"]').innerText()).toMatch(/made[ -]up/i);
      expect(requests).toContain(`${site.url}data/world/journey.json`);
      const time = () =>
        page.evaluate(() => (globalThis as Handle).travelMap!.replay.position.time);
      const first = await time();
      await expect.poll(time).toBeGreaterThan(first);

      expect(await links("?region=utah")).toEqual({ World: "./", Japan: japan });
      expect(await links("?region=japan")).toEqual({ Utah: utah, World: "./" });
      await page.goto(`${site.url}guide.html`);
      expect(await page.locator("body").innerText()).not.toMatch(only);
      await page.close();
    },
  );

  it("AC-11: dragged as far north or south as it goes, shows nothing beyond the world", async () => {
    const { page, ready } = await opened();
    await ready();
    await held(page, { center: [0, 0], zoom: 2 }); // the world is far taller than the view
    for (const down of [-5000, 5000]) {
      const { south, north } = await page.evaluate((down) => {
        const { map } = (globalThis as Handle).travelMap!;
        map.panBy([0, down], { duration: 0 });
        const bounds = map.getBounds();
        return { south: bounds.getSouth(), north: bounds.getNorth() };
      }, down);
      expect(north, "the north edge of the view").toBeLessThanOrEqual(85.06);
      expect(south, "the south edge of the view").toBeGreaterThanOrEqual(-85.06);
    }
    await page.close();
  });

  it("AC-12: without JavaScript, the privacy page credits Natural Earth and the one map", async () => {
    const viewport = { width: 360, height: 640 };
    const context = await site.browser.newContext({ viewport, javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(`${site.url}privacy.html`);
    const credit = page.locator('a[href^="https://www.naturalearthdata.com"]');
    expect(await credit.count(), "a link to Natural Earth").toBeGreaterThan(0);
    const text = (await page.locator("body").innerText()).replace(/\s+/g, " ");
    expect(text).toMatch(/every visitor downloads the same world map/i);
    for (const credited of CREDITS) expect(text).toMatch(credited);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
    await context.close();
  });
});
