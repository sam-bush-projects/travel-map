import { createServer } from "node:http";
import type { Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openSite } from "./browser.js";
import { android, HOME_JAPAN, HOME_UTAH, path } from "./made-up-timeline.js";
import { CREDITS, type Handle } from "./page.js";

const ISSUES = "https://github.com/sam-bush-projects/travel-map/issues";
const maps = [
  { query: "", day: path("2019-03-01T10:00:00-07:00", HOME_UTAH) },
  { query: "?region=japan", day: path("2019-03-10T10:00:00+09:00", HOME_JAPAN) },
];

/** Chooses a made-up file of one day, and waits until that day is replaying. */
async function replays(page: Page, day: ReturnType<typeof path>) {
  const button = page.getByRole("button", { name: "Use my Timeline", exact: true });
  await button.click({ trial: true, timeout: 30_000 });
  const chooser = page.waitForEvent("filechooser");
  await button.click();
  const buffer = Buffer.from(android(day));
  await (await chooser).setFiles({ name: "made-up.json", mimeType: "application/json", buffer });
  await expect.poll(() => page.locator('[role="status"]').innerText()).toMatch(/your travel/i);
  const time = () => page.evaluate(() => (globalThis as Handle).travelMap!.replay.position.time);
  const first = await time();
  expect(first).toBeGreaterThanOrEqual(Date.parse(day.startTime));
  await expect.poll(time).toBeGreaterThan(first);
  expect(await time()).toBeLessThanOrEqual(Date.parse(day.endTime));
}

type Watched = { refused?: string[] };

/** Aims a script, a picture and a request at another server, and waits for all three to end. */
const reach = (page: Page, other: string) =>
  page.evaluate(async (other) => {
    const load = (tag: "script" | "img") =>
      new Promise((done) => {
        const element = document.createElement(tag);
        element.onload = element.onerror = done;
        element.src = `${other}/${tag}`;
        document.body.append(element);
      });
    await Promise.all([load("script"), load("img"), fetch(`${other}/request`).catch(() => {})]);
  }, other);

describe("public-launch", () => {
  let site: Awaited<ReturnType<typeof openSite>>;
  beforeAll(async () => {
    site = await openSite();
  });
  afterAll(() => site?.close());

  it("AC-2: under the site's headers both maps replay, and another host is refused", async () => {
    const hits: string[] = [];
    const server = createServer((req, res) => {
      hits.push(req.url!);
      res.writeHead(200, { "access-control-allow-origin": "*" }).end();
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const other = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      for (const { query, day } of maps) {
        const page = await site.browser.newPage();
        const problems: string[] = [];
        page.on("pageerror", (error) => problems.push(error.message));
        await page.addInitScript(() => {
          const refused: string[] = ((globalThis as Watched).refused = []);
          addEventListener("securitypolicyviolation", (event) => refused.push(event.blockedURI));
        });
        const response = await page.goto(`${site.url}${query}`);
        const policy = response!.headers()["content-security-policy"];
        expect(policy, "sent with the page").toBeDefined();
        expect(policy).not.toContain("'unsafe-eval'");
        await replays(page, day);
        const refused = () => page.evaluate(() => (globalThis as Watched).refused!);
        expect(await refused(), "nothing of the site's own is refused").toEqual([]);
        expect(await page.getByRole("alert").allInnerTexts()).toEqual([]);
        expect(problems).toEqual([]);

        await reach(page, other);
        await expect.poll(async () => (await refused()).length).toBe(3);
        for (const uri of await refused()) expect(uri).toContain(other);
        expect(hits).toEqual([]);
        await page.close();
      }
      // The control: the same three do arrive when the headers are ignored.
      const context = await site.browser.newContext({ bypassCSP: true });
      const page = await context.newPage();
      await page.goto(site.url);
      await reach(page, other);
      expect([...hits].sort()).toEqual(["/img", "/request", "/script"]);
      await context.close();
    } finally {
      server.close();
    }
  });

  it.each([360, 1280])(
    "AC-3: at %i px wide without JavaScript, the privacy page says what happens to the file",
    async (width) => {
      const viewport = { width, height: 640 };
      const context = await site.browser.newContext({ viewport, javaScriptEnabled: false });
      const page = await context.newPage();
      const response = await page.goto(`${site.url}privacy.html`);
      expect(response!.status()).toBe(200);
      const text = (await page.locator("body").innerText()).replace(/\s+/g, " ");
      for (const said of [
        /read (in|by) your (web )?browser/i,
        /never uploaded, stored or logged/i,
        /reload\w*[^.]*forgets/i,
        /no accounts, cookies or analytics/i,
        /Cloudflare[^.]*IP address[^.]*pages/i,
        /none of (it|this|that) comes from (your|the) file/i,
        /airplane mode[^.]*(\.[^.]*)?replays/i,
        /never attach[^.]*Timeline/i,
        /Open Database License/,
        /OpenStreetMap[^.]*Open Database License|Open Database License[^.]*OpenStreetMap/,
        ...CREDITS,
      ])
        expect(text).toMatch(said);
      expect(await page.locator(`a[href^="${ISSUES}"]`).count()).toBeGreaterThan(0);
      const licence = page.locator('a[href^="https://opendatacommons.org/licenses/odbl"]');
      expect(await licence.count()).toBeGreaterThan(0);
      expect(await context.cookies()).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await context.close();
    },
  );

  it("AC-4: the privacy page opens in a new tab, and the visitor's replay is still there", async () => {
    const context = await site.browser.newContext();
    const page = await context.newPage();
    await page.goto(site.url);
    const { day } = maps[0]!;
    await replays(page, day);
    const opened = context.waitForEvent("page", { timeout: 10_000 });
    opened.catch(() => {}); // a missing link fails on the click below
    await page.getByRole("link", { name: /privacy/i }).click({ timeout: 10_000 });
    const tab = await opened;
    await tab.waitForLoadState();
    expect(tab.url()).toMatch(/\/privacy(\.html)?$/);
    expect(await tab.locator("body").innerText()).toMatch(/never uploaded/i);
    await page.bringToFront();
    expect(page.url()).toBe(site.url);
    expect(await page.locator('[role="status"]').innerText()).toMatch(/your travel/i);
    const time = await page.evaluate(() => (globalThis as Handle).travelMap!.replay.position.time);
    expect(time).toBeGreaterThanOrEqual(Date.parse(day.startTime));
    expect(time).toBeLessThanOrEqual(Date.parse(day.endTime));
    await context.close();
  });
});
