import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { GeoJSONSource } from "maplibre-gl";
import type { Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { kmToLeg } from "../src/domain/geo.js";
import type { Journey } from "../src/domain/replay.js";
import { openSite } from "./browser.js";
import {
  android,
  ELSEWHERE,
  HOME_JAPAN,
  HOME_UTAH,
  path,
  visit as stay,
} from "./made-up-timeline.js";
import {
  brightness,
  DARK,
  drawn,
  hideNames,
  HOUR,
  journey,
  leg,
  LIT,
  mapBox,
  offLeg,
  picture,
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

/** Shows the whole region again: a file's travel is followed close in. */
const wholeRegion = (page: Page) =>
  page.evaluate(() => {
    const { map } = (globalThis as Handle).travelMap!;
    const all = map.cameraForBounds([-114.1, 36.95, -109.0, 42.05], { padding: 24 })!;
    map.jumpTo(all);
  });

const japanData = await readFile(
  new URL("../public/data/japan/journey.json", import.meta.url),
  "utf8",
);
const span = ({ points }: Journey) => [points[0]!.time, points.at(-1)!.time] as const;
const demoSpans = { utah: span(journey), japan: span(JSON.parse(japanData) as Journey) };

const MARKER = "Zyzzyva";
const utahDays = [
  path("2019-03-01T10:00:00-07:00", HOME_UTAH),
  path("2019-03-02T10:00:00-07:00", HOME_UTAH),
];
const japanDay = path("2019-03-10T10:00:00+09:00", HOME_JAPAN);
const elsewhereDay = path("2019-03-20T10:00:00Z", ELSEWHERE);
const texts = {
  notJson: `${MARKER} {`,
  takeout: JSON.stringify({ timelineObjects: [{ note: MARKER }] }),
  noTravel: JSON.stringify({ note: MARKER }),
  japanOnly: android(japanDay),
  utahOnly: android(...utahDays),
  empty: "[\n\n]", // an iPhone with no Timeline saved
  neither: android(elsewhereDay),
  partly: android(...utahDays, japanDay, elsewhereDay, { startTime: MARKER, visit: {} }),
};

type Slowed = { slow?: number; leap?: number };

/** A page, and what a visitor does and sees on it. */
async function visit(page: Page, url: string) {
  // When asked, reading takes a long time once, and the replay's leap across it is noted.
  await page.addInitScript(() => {
    const parse = JSON.parse;
    JSON.parse = (...args: Parameters<typeof parse>) => {
      const held = globalThis as Slowed;
      const wait = held.slow;
      if (wait) {
        delete held.slow;
        const slider = document.querySelector<HTMLInputElement>("#controls input")!;
        const before = Number(slider.value);
        requestAnimationFrame(() =>
          requestAnimationFrame(() => (held.leap = Number(slider.value) - before)),
        );
        for (const until = performance.now() + wait; performance.now() < until;);
      }
      return parse(...args) as unknown;
    };
  });
  await page.goto(url);
  const button = page.getByRole("button", { name: "Use my Timeline", exact: true });
  await button.click({ trial: true, timeout: 30_000 });
  const status = page.locator('[role="status"]');
  const slider = page.getByRole("slider", { name: "Replay position" });
  const second = async () => Number(await slider.inputValue());
  const time = () => page.evaluate(() => (globalThis as Handle).travelMap!.replay.position.time);

  /** Chooses a file, and waits until it has been read. */
  async function choose(text: string) {
    const chooser = page.waitForEvent("filechooser");
    await button.click();
    const buffer = Buffer.from(text);
    await (await chooser).setFiles({ name: "made-up.json", mimeType: "application/json", buffer });
    await expect.poll(() => button.isEnabled()).toBe(true);
    return status.innerText();
  }

  /** Chooses a file that isn't replayed, and checks that the replay before it carries on. */
  async function refused(text: string, [from, to]: readonly [number, number], slow = false) {
    await slider.fill("0");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect.poll(second).toBeGreaterThan(0);
    const before = await second();
    if (slow) await page.evaluate(() => void ((globalThis as Slowed).slow = 4000));
    const said = await choose(text);
    if (slow) {
      const leap = () => page.evaluate(() => (globalThis as Slowed).leap);
      await expect.poll(leap).toBeDefined();
      expect(await leap(), "seconds the replay leapt while reading").toBeLessThan(2.5);
    }
    expect(await page.getByRole("button", { name: "Pause", exact: true }).isVisible()).toBe(true);
    const after = await second();
    expect(after).toBeGreaterThanOrEqual(before);
    await expect.poll(second).toBeGreaterThan(after);
    expect(await time()).toBeGreaterThanOrEqual(from);
    expect(await time()).toBeLessThanOrEqual(to);
    expect(said).not.toContain(MARKER);
    return said;
  }

  /** Whether the words stand out: a filled box, in larger type than the words beside it. */
  const standsOut = () =>
    status.evaluate((words) => {
      const [box, beside] = [getComputedStyle(words), getComputedStyle(words.parentElement!)];
      const filled = box.backgroundColor !== "rgba(0, 0, 0, 0)" && box.display === "block";
      return filled && parseFloat(box.fontSize) > parseFloat(beside.fontSize);
    });

  /** No sideways scroll, and on a phone the map keeps at least half the height. */
  async function fits() {
    const { width, height } = page.viewportSize()!;
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (width === 360) expect((await mapBox(page)).height).toBeGreaterThanOrEqual(height / 2);
  }

  return { button, status, choose, refused, standsOut, fits, time };
}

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

    await page.getByRole("button", { name: "Pause", exact: true }).click();
    await wholeRegion(page);
    await drawn(page);
    await hideNames(page);
    expect((await brightness(page, demoOnly)).max, "only the demo").toBeLessThan(DARK);
    await page.evaluate(
      () => void (globalThis as Handle).travelMap!.map.jumpTo({ center: [-112, 39.3], zoom: 9 }),
    );
    await drawn(page);
    const lit = async () => (await brightness(page, offLeg(1))).min;
    const dark = async () => (await brightness(page, offLeg(4))).max;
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
    await wholeRegion(page);
    await drawn(page);
    expect((await brightness(page, demoOnly)).max, "only the demo").toBeLessThan(DARK);
    await page.evaluate(
      () => void (globalThis as Handle).travelMap!.map.jumpTo({ center: [-112, 39.3], zoom: 9 }),
    );
    await drawn(page);
    // The file's 44.5 km clear about 1.8 km to each side.
    await expect.poll(async () => (await brightness(page, offLeg(1))).min).toBeGreaterThan(LIT);
    await expect.poll(async () => (await brightness(page, offLeg(4))).max).toBeLessThan(DARK);
    await page.close();
  });

  it.each([
    [360, 640],
    [1280, 720],
  ])(
    "AC-6: at %i px wide, says why a file isn't replayed and carries on",
    async (width, height) => {
      const page = await site.browser.newPage({ viewport: { width, height } });
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(error.message));
      const { choose, refused, standsOut, fits, time } = await visit(page, site.url);
      expect(await standsOut(), "before a file is chosen").toBe(false);

      const why: string[] = [];
      for (const text of [texts.notJson, texts.takeout, texts.noTravel, texts.empty]) {
        const said = await refused(text, demoSpans.utah, text === texts.notJson);
        expect(said, "whose travel is on the map").toMatch(/made[ -]up/i);
        expect(await standsOut(), said).toBe(true);
        why.push(said);
        await fits();
      }
      expect(new Set(why).size, why.join(" | ")).toBe(4);
      expect(why[1]).toMatch(/older|takeout/i);
      expect(why[3]).toMatch(/empty/i);

      const japanOnly = await refused(texts.japanOnly, demoSpans.utah, true);
      expect(japanOnly).toMatch(/Japan/);
      expect(japanOnly).toMatch(/made[ -]up/i);
      await fits();

      const neither = await refused(texts.neither, demoSpans.utah);
      expect(neither).toMatch(/either|neither|both/i);
      expect(neither).toMatch(/made[ -]up/i);
      expect(await standsOut(), neither).toBe(true);
      await fits();

      // Two of the file's four days are in Utah, and one entry can't be read.
      const partly = await choose(texts.partly);
      expect(partly).toMatch(/\b2 of (your |the )?4 days\b/i);
      expect(partly).toMatch(/skipped\D*1\b|\b1\b[^.]*skipped/i);
      expect(partly).not.toMatch(/made[ -]up/i);
      expect(await standsOut(), "after a file that replays").toBe(false);
      const own = [Date.parse(utahDays[0]!.startTime), Date.parse(utahDays[1]!.endTime)] as const;
      await expect.poll(time).toBeGreaterThanOrEqual(own[0]);
      await expect.poll(time).toBeLessThanOrEqual(own[1]);
      await fits();

      // Now the earlier replay is the visitor's own.
      const later = await refused(texts.notJson, own);
      expect(later).toMatch(/your travel/i);
      expect(later).not.toMatch(/made[ -]up/i);
      await fits();
      expect(await page.getByRole("alert").allInnerTexts()).toEqual([]);
      expect(problems).toEqual([]);
      await page.close();

      const other = await site.browser.newPage({ viewport: { width, height } });
      const japan = await visit(other, `${site.url}?region=japan`);
      const utahOnly = await japan.refused(texts.utahOnly, demoSpans.japan);
      expect(utahOnly).toMatch(/Utah/);
      expect(utahOnly).toMatch(/made[ -]up/i);
      await japan.fits();
      await other.close();
    },
  );

  it("AC-6: a map that can't draw the file's travel says so, and doesn't blame the file", async () => {
    const page = await site.browser.newPage();
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    const { button, status } = await visit(page, site.url);
    await drawn(page);
    // From now on no new drawing program can be made.
    await page.evaluate(() => {
      const gl = WebGL2RenderingContext.prototype;
      const real = gl.getProgramParameter;
      gl.getProgramParameter = function (made, name) {
        return name === this.LINK_STATUS ? false : (real.call(this, made, name) as unknown);
      };
    });
    const chooser = page.waitForEvent("filechooser");
    await button.click();
    const buffer = Buffer.from(texts.utahOnly);
    await (await chooser).setFiles({ name: "made-up.json", mimeType: "application/json", buffer });

    const alert = page.getByRole("alert");
    await expect.poll(() => alert.isVisible()).toBe(true);
    expect(await alert.innerText()).toMatch(/WebGL/i);
    await expect.poll(() => status.innerText()).not.toMatch(/reading/i);
    expect(await status.innerText()).not.toMatch(
      /could not be used|can't be used|not a Timeline|choose the/i,
    );
    expect(await button.isEnabled()).toBe(false);
    // Frames go on being painted, with nothing thrown by the layer that never got set up.
    await page.evaluate(async () => {
      const { map } = (globalThis as Handle).travelMap!;
      for (let frame = 0; frame < 3; frame++)
        await new Promise((done) => void (map.once("render", done), map.triggerRepaint()));
    });
    expect(problems).toEqual([]);
    await page.close();
  });

  it("AC-8: clearing built in small steps looks like one seek, and going back darkens", async () => {
    const page = await site.browser.newPage();
    await page.goto(site.url);
    await drawn(page);
    await hideNames(page);
    const slider = page.getByRole("slider", { name: "Replay position" });
    const shown = async (second: number) => {
      await slider.fill(String(second));
      await drawn(page);
      return picture(page);
    };
    const [start, once] = [await shown(0), await shown(45)];
    expect(once).not.toBe(start);
    expect(await shown(0), "dark again").toBe(start);
    await page.evaluate(async () => {
      const { map } = (globalThis as Handle).travelMap!;
      const input = document.querySelector<HTMLInputElement>("#controls input")!;
      for (let step = 1; step <= 90; step++) {
        input.value = String(step / 2);
        const painted = new Promise((done) => void map.once("render", done));
        input.dispatchEvent(new Event("input"));
        await painted;
      }
    });
    await drawn(page);
    expect(await picture(page)).toBe(once);
    await page.close();
  });

  it("AC-9: shows Home and a long visit's icon, and no path at a GPS error", async () => {
    const page = await site.browser.newPage();
    const { choose } = await visit(page, site.url);
    const north = (lat: number) => ({ lon: -112, lat });
    const error = { lon: -110.5, lat: 40.5 };
    const drive = [north(39.1), north(39.12), error, north(39.14), north(39.16)];
    const minute = (i: number) => `2019-03-01T18:0${i}:00Z`;
    await choose(
      android(
        stay("2019-03-01T08:00:00Z", 8, north(39.1), "INFERRED_HOME"),
        {
          startTime: minute(0),
          endTime: minute(4),
          timelinePath: drive.map(({ lat, lon }, i) => ({
            point: `${lat}°, ${lon}°`,
            time: minute(i),
          })),
        },
        stay("2019-03-01T19:00:00Z", 5, north(39.3)),
        stay("2019-03-02T01:00:00Z", 1, north(39.5)),
      ),
    );
    await page.getByRole("slider", { name: "Replay position" }).fill("60");
    const stops = () =>
      page.evaluate(async () => {
        const { map } = (globalThis as Handle).travelMap!;
        const data = await map.getSource<GeoJSONSource>("icons")!.getData();
        const { features } = data as { features: { properties: Record<string, string> }[] };
        return features
          .filter((f) => f.properties.kind === "stop")
          .map((f) => f.properties.name)
          .sort();
      });
    await expect.poll(stops).toEqual(["", "Home"]);
    await drawn(page);
    await hideNames(page);
    const around = (at: { lon: number; lat: number }) =>
      [-0.005, 0, 0.005].flatMap((x) =>
        [-0.02, 0.02].map((y) => ({ lon: at.lon + x, lat: at.lat + y })),
      );
    const look = async (at: { lon: number; lat: number }) => {
      await page.evaluate(
        ({ lon, lat }) =>
          void (globalThis as Handle).travelMap!.map.jumpTo({ center: [lon, lat], zoom: 9 }),
        at,
      );
      await drawn(page);
      return brightness(page, around(at));
    };
    expect((await look(north(39.12))).min, "the drive").toBeGreaterThan(LIT);
    expect((await look(error)).max, "the error").toBeLessThan(DARK);
    await page.close();
  });

  /** The export steps, as the dialog shows them. */
  async function shownSteps(page: Page) {
    const dialog = page.getByRole("dialog");
    await expect.poll(() => dialog.isVisible()).toBe(true);
    const text = await dialog.innerText();
    expect(text).toMatch(/Timeline\.json/);
    expect(text).toMatch(/location-history\.json/);
    expect(text).toMatch(/Android/);
    expect(text).toMatch(/iPhone/);
    expect(text, "the promise").toMatch(
      /stays on (this|your|the) (device|phone)|never leaves (this|your|the) (device|phone)/i,
    );
    const lists = dialog.getByRole("list");
    expect(await lists.count()).toBe(2);
    const [one, two] = (await lists.allInnerTexts()) as [string, string];
    const [iphone, android] = /profile/i.test(one) ? [one, two] : [two, one];
    expect(iphone).toMatch(
      /profile[\s\S]*Settings[\s\S]*Personal content[\s\S]*Export Timeline data[\s\S]*Save to Files/i,
    );
    expect(iphone, "the newer name").toMatch(/Location (&|and) Privacy/i);
    expect(android).toMatch(
      /Settings[\s\S]*Location[\s\S]*Location services[\s\S]*Timeline[\s\S]*Export Timeline data[\s\S]*Continue[\s\S]*Save/i,
    );
    expect(text, "where else to look").toMatch(/search/i);
    return dialog;
  }

  it.each([
    [360, 640],
    [1280, 720],
  ])("AC-11: at %i px wide, shows the export steps for both phones", async (width, height) => {
    const page = await site.browser.newPage({ viewport: { width, height } });
    await page.goto(site.url);
    await page
      .getByRole("button", { name: "Use my Timeline", exact: true })
      .click({ trial: true, timeout: 30_000 }); // no request is left in flight
    await drawn(page);
    const open = page.getByRole("button", { name: "How to get the file", exact: true });
    const dialog = page.getByRole("dialog");
    expect(await dialog.isVisible()).toBe(false);
    const requests: string[] = [];
    page.context().on("request", (request) => requests.push(request.url()));

    await open.click({ timeout: 10_000 });
    await shownSteps(page);
    /** No sideways scroll, on the page or in the dialog, and the map keeps half the height. */
    const fits = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect((await mapBox(page)).height).toBeGreaterThanOrEqual(height / 2);
    };
    await fits();
    expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
    expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const close = dialog.getByRole("button", { name: "Close", exact: true });
    expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // A sandboxed page, such as the private preview, blocks forms.
    expect(await page.locator("dialog form").count()).toBe(0);

    await close.click();
    await expect.poll(() => dialog.isVisible()).toBe(false);
    await fits();
    await open.click();
    await expect.poll(() => dialog.isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    await expect.poll(() => dialog.isVisible()).toBe(false);

    // On a short screen the dialog stays inside it, and scrolls to all that it holds.
    await page.setViewportSize({ width, height: 320 });
    await open.click();
    const box = (await dialog.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(320);
    const last = dialog.getByRole("listitem").last();
    await last.scrollIntoViewIfNeeded();
    const seen = (await last.boundingBox())!;
    expect(seen.y + seen.height).toBeLessThanOrEqual(320);
    await close.click();
    await expect.poll(() => dialog.isVisible()).toBe(false);

    expect(requests.filter((url) => !/^(blob|data):/.test(url))).toEqual([]);
    await page.close();
  });

  it.each(["before the map has loaded", "when the map can't be drawn"])(
    "AC-11: the export steps open %s",
    async (when) => {
      const page = await site.browser.newPage();
      if (when.startsWith("before")) {
        // Never answered, so the map is never made.
        await page.route("**/data/journey.json", () => {});
      } else {
        await page.addInitScript(() => {
          HTMLCanvasElement.prototype.getContext = () => null;
        });
      }
      await page.goto(site.url, { waitUntil: "domcontentloaded" });
      if (!when.startsWith("before"))
        await expect.poll(() => page.getByRole("alert").isVisible()).toBe(true);
      await page
        .getByRole("button", { name: "How to get the file", exact: true })
        .click({ timeout: 10_000 });
      const dialog = await shownSteps(page);
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await expect.poll(() => dialog.isVisible()).toBe(false);
      await page.close();
    },
  );
});
