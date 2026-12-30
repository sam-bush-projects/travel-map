import { createServer } from "node:http";
import type { BrowserContext, Locator, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REGIONS } from "../src/domain/regions.js";
import { openSite } from "./browser.js";
import { android, ELSEWHERE, HOME_JAPAN, HOME_UTAH, path } from "./made-up-timeline.js";
import { CREDITS, mapBox, type Handle } from "./page.js";

const ISSUES = "https://github.com/sam-bush-projects/travel-map/issues";
const maps = [
  { query: "?region=utah", day: path("2019-03-01T10:00:00-07:00", HOME_UTAH) },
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

/** A word in every refused file, which no message may repeat. */
const MARKER = "Zyzzyva";
const day = (from: typeof HOME_UTAH) => path("2019-03-20T10:00:00Z", from);
const withMarker = (from: typeof HOME_UTAH) => android(day(from), { startTime: MARKER, visit: {} });
/** Each kind of refused file: its help's id in the guide, and how the refusal begins. */
const refusals = [
  { id: "not-json", text: `${MARKER} {`, says: /^This file is not JSON\./ },
  {
    id: "takeout",
    text: JSON.stringify({ timelineObjects: [{ note: MARKER }] }),
    says: /^This is an older Google Takeout file\./,
  },
  {
    id: "empty",
    text: JSON.stringify({ semanticSegments: [], note: MARKER }),
    says: /^This export is empty/,
  },
  { id: "no-travel", text: JSON.stringify({ note: MARKER }), says: /^This file has no travel/ },
  {
    id: "other-places",
    text: withMarker(ELSEWHERE),
    says: /^Your file has no travel on either map/,
  },
  {
    id: "other-places",
    text: withMarker(HOME_JAPAN),
    says: /^Your file has no travel on the Utah map/,
  },
  {
    id: "other-places",
    text: withMarker(HOME_UTAH),
    says: /^Your file has no travel on the Japan map/,
    query: "?region=japan",
  },
  // The browser can't read this one: see the test.
  {
    id: "unopened",
    text: withMarker(HOME_UTAH),
    says: /^This file could not be opened\./,
    unreadable: true,
  },
];

/** The guide's help ids, and what the help under each one is about. */
const HELP = {
  "not-json": [/JSON/],
  takeout: [/Takeout/, /(can[’']t|cannot|can not) (be )?read|(doesn[’']t|does not) read/i],
  empty: [/empty|no Timeline/i],
  "no-travel": [/travel/i],
  unopened: [/open/i],
  "other-places": [/Utah/, /Japan/],
};

/** The words from a heading with this id up to the next heading; "" when there is no such one. */
const helpAt = (page: Page, id: string) =>
  page.evaluate((id) => {
    const heading = document.getElementById(id);
    if (!heading || !/^H[1-6]$/.test(heading.tagName)) return "";
    const under: string[] = [];
    let next = heading.nextElementSibling as HTMLElement | null;
    for (; next && !/^H[1-6]$/.test(next.tagName); next = next.nextElementSibling as HTMLElement)
      under.push(next.innerText);
    return under.join(" ").replace(/\s+/g, " ").trim();
  }, id);

/** Clicks a link that must open a new tab, and returns that tab, loaded. */
async function followed(context: BrowserContext, link: Locator) {
  const opened = context.waitForEvent("page", { timeout: 10_000 });
  opened.catch(() => {}); // a missing link fails on the click below
  await link.click({ timeout: 10_000 });
  const tab = await opened;
  await tab.waitForLoadState();
  return tab;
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
      await page.goto(`${site.url}?region=utah`);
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

  it("AC-4: the privacy page and the guide open in new tabs, and the replay is still there", async () => {
    const context = await site.browser.newContext();
    const page = await context.newPage();
    await page.goto(`${site.url}?region=utah`);
    const { day } = maps[0]!;
    await replays(page, day);
    async function stillReplaying() {
      await page.bringToFront();
      expect(page.url()).toBe(`${site.url}?region=utah`);
      expect(await page.locator('[role="status"]').innerText()).toMatch(/your travel/i);
      const time = await page.evaluate(
        () => (globalThis as Handle).travelMap!.replay.position.time,
      );
      expect(time).toBeGreaterThanOrEqual(Date.parse(day.startTime));
      expect(time).toBeLessThanOrEqual(Date.parse(day.endTime));
    }

    const privacy = await followed(context, page.getByRole("link", { name: /privacy/i }));
    expect(privacy.url()).toMatch(/\/privacy(\.html)?$/);
    expect(await privacy.locator("body").innerText()).toMatch(/never uploaded/i);
    await stillReplaying();

    await page.getByRole("button", { name: "How to get the file", exact: true }).click();
    const dialog = page.getByRole("dialog");
    const link = dialog.getByRole("link", { name: "Full guide", exact: true });
    expect(await link.count(), "the export steps link to the guide").toBe(1);
    const guide = await followed(context, link);
    expect(guide.url()).toMatch(/\/guide(\.html)?$/);
    expect(await guide.locator("body").innerText()).toMatch(/Export Timeline data/);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await stillReplaying();
    await context.close();
  });

  it.each([
    [360, 640],
    [1280, 720],
  ])("AC-6: at %i px wide, the map page says which maps there are", async (width, height) => {
    const names = REGIONS.map((region) => region.name).join(" and ");
    const sentence = `Only travel in ${names} can be shown.`;
    for (const { query } of maps) {
      const page = await site.browser.newPage({ viewport: { width, height } });
      await page.goto(`${site.url}${query}`);
      // Enabled once the map has loaded, with no file chosen.
      const button = page.getByRole("button", { name: "Use my Timeline", exact: true });
      await button.click({ trial: true, timeout: 30_000 });
      const panel = (await page.locator("#import").innerText()).replace(/\s+/g, " ");
      expect(panel).toContain(sentence);
      const box = (await page.getByText(sentence).boundingBox())!;
      expect(box.y + box.height, "on the screen").toBeLessThanOrEqual(height);
      expect((await mapBox(page)).height).toBeGreaterThanOrEqual(height / 2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.close();
    }
    // The world map shows travel anywhere, so its page doesn't say it.
    const world = await site.browser.newPage({ viewport: { width, height } });
    await world.goto(`${site.url}?region=world`);
    const button = world.getByRole("button", { name: "Use my Timeline", exact: true });
    await button.click({ trial: true, timeout: 30_000 });
    expect(await world.locator("#import").innerText()).not.toContain("Only travel in");
    await world.close();
  });

  it.each([360, 1280])(
    "AC-7: at %i px wide without JavaScript, the guide shows the steps and the help",
    async (width) => {
      const viewport = { width, height: 640 };
      const context = await site.browser.newContext({ viewport, javaScriptEnabled: false });
      const page = await context.newPage();
      const response = await page.goto(`${site.url}guide.html`);
      expect(response!.status()).toBe(200);
      const text = (await page.locator("body").innerText()).replace(/\s+/g, " ");

      const steps = async (only: RegExp) =>
        (await page.locator("ol").filter({ hasText: only }).allInnerTexts()).join(" ");
      expect(await steps(/Location services/)).toMatch(
        /Settings[\s\S]*Location[\s\S]*Location services[\s\S]*Timeline[\s\S]*Export Timeline data[\s\S]*Continue[\s\S]*Save/i,
      );
      expect(await steps(/profile/i)).toMatch(
        /profile[\s\S]*Settings[\s\S]*Personal content[\s\S]*Export Timeline data[\s\S]*Save to Files/i,
      );

      const date =
        /\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) \d{4}/;
      for (const said of [
        /Android/,
        /iPhone/,
        /Timeline\.json/,
        /location-history\.json/,
        /Location (&|and) Privacy/i,
        /search/i,
        // When the steps were checked, and on which phones.
        /iPhone[^.]*28 December 2026|28 December 2026[^.]*iPhone/,
        new RegExp(`Android[^.]*${date.source}`),
        /Timeline (has to|had to|must|needs to)[^.]*\bon\b|(if|unless|when) Timeline was[^.]*\b(on|off)\b/i,
        /delet\w+[^.]*(can[’']t|cannot|can not)[^.]*export|(can[’']t|cannot|can not) export[^.]*delet/i,
        /Downloads/,
        /Files app/,
        /computer/i,
        /cable/i,
        /public link/i,
      ])
        expect(text).toMatch(said);

      for (const [id, about] of Object.entries(HELP)) {
        const heading = page.locator(`:is(h1, h2, h3, h4, h5, h6)#${id}`);
        expect(await heading.count(), `a heading with the id ${id}`).toBe(1);
        const help = await helpAt(page, id);
        expect(help.length, `help under ${id}`).toBeGreaterThan(20);
        const words = `${await heading.innerText()} ${help}`;
        for (const said of about) expect(words, id).toMatch(said);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await context.close();
    },
  );

  it("AC-8: each refused file links to its help in the guide, and no message quotes it", async () => {
    for (const { id, text, says, query = "?region=utah", unreadable } of refusals) {
      const context = await site.browser.newContext();
      const page = await context.newPage();
      const messages: string[] = [];
      context.on("console", (message) => messages.push(message.text()));
      await page.goto(`${site.url}${query}`);
      const button = page.getByRole("button", { name: "Use my Timeline", exact: true });
      await button.click({ trial: true, timeout: 30_000 });
      const status = page.locator('[role="status"]');
      const link = status.getByRole("link", { name: "Help with this file", exact: true });
      expect(await link.count(), "no help before a file is chosen").toBe(0);
      if (unreadable)
        await page.evaluate((marker) => {
          Blob.prototype.text = () => Promise.reject(new Error(marker));
        }, MARKER);

      const chooser = page.waitForEvent("filechooser");
      await button.click();
      const buffer = Buffer.from(text);
      await (
        await chooser
      ).setFiles({ name: "made-up.json", mimeType: "application/json", buffer });
      await expect.poll(() => button.isEnabled()).toBe(true);
      const said = await status.innerText();
      expect(said, "the refusal's own words").toMatch(says);
      expect(await link.count(), `a link to the help for: ${said}`).toBe(1);
      expect(said.trim(), "the link is last").toMatch(/Help with this file$/);
      expect(await link.getAttribute("href")).toBe(`./guide.html#${id}`);
      expect(await link.getAttribute("target")).toBe("_blank");
      const box = await status.evaluate((words) => getComputedStyle(words).backgroundColor);
      const color = await link.evaluate((a) => getComputedStyle(a).color);
      expect(color, "the link can be seen in its box").not.toBe(box);

      const tab = await followed(context, link);
      expect(tab.url()).toMatch(new RegExp(`/guide(\\.html)?#${id}$`));
      expect(await tab.locator(`#${id}`).isVisible()).toBe(true);
      expect((await helpAt(tab, id)).length, `help under ${id}`).toBeGreaterThan(20);

      await page.bringToFront();
      expect(await status.innerText(), "the refusal is still there").toBe(said);
      const shown = [
        said,
        ...(await page.getByRole("alert").allInnerTexts()),
        await page.locator("body").innerText(),
        await tab.locator("body").innerText(),
        tab.url(),
        ...messages,
      ];
      expect(shown.join(" ")).not.toContain(MARKER);
      await context.close();
    }
  });
});
