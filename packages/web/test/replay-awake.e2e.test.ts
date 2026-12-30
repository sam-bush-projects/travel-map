import { fileURLToPath } from "node:url";
import type { Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openSite } from "./browser.js";

const file = fileURLToPath(new URL("fixtures/timeline/android.json", import.meta.url));

/**
 * How the browser's wake lock behaves in a test: Chrome's own; a stand-in that grants at once,
 * answers when told, refuses until the page is tapped, always refuses or lets go early; or none.
 */
type Mode = "real" | "grant" | "later" | "tap" | "refuse" | "early" | "none";

type Locks = {
  locks: {
    requests: number;
    granted: { released: boolean }[];
    refusals: string[];
    answer: () => void;
    setHidden: (hidden: boolean) => void;
  };
};

/** Runs in the page, before its own scripts: stands in for the wake lock and records it. */
function standIn(mode: Mode) {
  if (mode === "none") delete (Navigator.prototype as { wakeLock?: unknown }).wakeLock;

  class Sentinel extends EventTarget {
    released = false;
    release() {
      if (!this.released) {
        this.released = true;
        this.dispatchEvent(new Event("release"));
      }
      return Promise.resolve();
    }
  }
  const waiting: (() => void)[] = [];
  const frames: FrameRequestCallback[] = [];
  const frame = window.requestAnimationFrame.bind(window);
  let hidden = false;
  let tapping = false;
  let tapped = false;

  const locks: Locks["locks"] = {
    requests: 0,
    granted: [],
    refusals: [],
    answer: () => waiting.splice(0).forEach((grant) => grant()),
    // A headless tab can't really be hidden, so act as one, as controls.e2e.test.ts does.
    setHidden(value) {
      hidden = value;
      if (hidden) for (const lock of locks.granted) void (lock as Sentinel).release();
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
      if (!hidden) frames.splice(0).forEach(frame);
    },
  };
  Object.assign(globalThis, { locks });
  Object.defineProperty(document, "hidden", { get: () => hidden });
  Object.defineProperty(document, "visibilityState", {
    get: () => (hidden ? "hidden" : "visible"),
  });
  window.requestAnimationFrame = (callback) => (hidden ? frames.push(callback) : frame(callback));

  // A tap lasts as long as its event's own task. Only the visitor's own events count.
  for (const type of ["pointerup", "click", "keydown"])
    window.addEventListener(
      type,
      (event) => {
        if (!event.isTrusted) return;
        tapping = true;
        setTimeout(() => (tapping = false));
      },
      true,
    );

  if (mode === "none") return;
  const real = navigator.wakeLock.request.bind(navigator.wakeLock);
  const grant = () => {
    const lock = new Sentinel();
    locks.granted.push(lock);
    if (mode === "early") setTimeout(() => void lock.release(), 100);
    return lock;
  };
  const refuse = () => {
    locks.refusals.push("refused");
    return Promise.reject(new DOMException("Refused", "NotAllowedError"));
  };
  const request = (type: "screen") => {
    locks.requests++;
    if (mode === "real")
      return real(type).then(
        (lock) => (locks.granted.push(lock), lock),
        (error: Error) => {
          locks.refusals.push(`${error.name}: ${error.message}`);
          throw error;
        },
      );
    if (hidden || mode === "refuse") return refuse();
    if (mode === "tap" && !(tapped ||= tapping)) return refuse();
    if (mode === "later")
      return new Promise<Sentinel>((done) => void waiting.push(() => done(grant())));
    return Promise.resolve(grant());
  };
  Object.defineProperty(navigator.wakeLock, "request", { value: request });
}

const read = (page: Page) =>
  page.evaluate(() => {
    const { requests, granted, refusals } = (globalThis as unknown as Locks).locks;
    const held = granted.filter((lock) => !lock.released).length;
    return { requests, granted: granted.length, held, refusals };
  });

/** Waits until this many locks are held, and checks that the number then stays. */
async function expectHeld(page: Page, count: number, when: string) {
  const held = async () => (await read(page)).held;
  await expect.poll(held, { message: `locks held ${when}` }).toBe(count);
  await page.waitForTimeout(300);
  expect(await held(), `locks still held ${when}`).toBe(count);
}

/** Waits until the page has asked for a lock. */
const expectAsked = (page: Page, when: string) =>
  expect
    .poll(async () => (await read(page)).requests, { message: `requests ${when}` })
    .toBeGreaterThan(0);

const button = (page: Page, name: "Play" | "Pause" | "Use my Timeline") =>
  page.getByRole("button", { name, exact: true });
const slider = (page: Page) => page.getByRole("slider", { name: "Replay position" });

describe("replay-awake", () => {
  let site: Awaited<ReturnType<typeof openSite>>;
  beforeAll(async () => {
    site = await openSite();
  });
  afterAll(() => site?.close());

  /** Opens the site with this wake lock, and waits until the opening replay plays. */
  async function open(mode: Mode) {
    const page = await site.browser.newPage();
    page.setDefaultTimeout(15_000);
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.addInitScript(standIn, mode);
    await page.goto(`${site.url}?region=utah`);
    await button(page, "Pause").waitFor({ timeout: 30_000 });
    return { page, problems };
  }

  it("AC-1: Chrome's own lock is held while a replay plays, and not when paused, moved or ended", async () => {
    const { page, problems } = await open("real");
    await expectHeld(page, 1, "when a replay starts");
    expect((await read(page)).refusals, "Chrome's own refusals").toEqual([]);

    await button(page, "Pause").click();
    await expectHeld(page, 0, "when paused");
    await button(page, "Play").click();
    await expectHeld(page, 1, "when play is pressed again");

    await slider(page).fill("20");
    await expectHeld(page, 0, "when moved with the slider");
    await button(page, "Play").click();
    await expectHeld(page, 1, "when play is pressed after a move");

    await slider(page).fill("56");
    await button(page, "Play").click();
    await expectHeld(page, 1, "near the end");
    await button(page, "Play").waitFor();
    await expectHeld(page, 0, "at the end");
    await button(page, "Play").click();
    await expectHeld(page, 1, "when the replay starts over");
    expect(problems).toEqual([]);
    await page.close();
  });

  it("AC-1: a pause before the browser has answered leaves no lock held", async () => {
    const { page, problems } = await open("later");
    await expectAsked(page, "when a replay starts");
    const answer = () => page.evaluate(() => (globalThis as unknown as Locks).locks.answer());

    await button(page, "Pause").click();
    await answer();
    await expectHeld(page, 0, "after a late answer to a paused replay");
    expect((await read(page)).granted, "locks the browser granted").toBeGreaterThan(0);

    await button(page, "Play").click();
    await answer();
    await expectHeld(page, 1, "when play is pressed again");
    expect(problems).toEqual([]);
    await page.close();
  });

  it("AC-2: asks again when the page comes back, only if a replay is playing", async () => {
    const { page, problems } = await open("grant");
    const setHidden = (hidden: boolean) =>
      page.evaluate((value) => (globalThis as unknown as Locks).locks.setHidden(value), hidden);
    await expectHeld(page, 1, "when a replay starts");

    await setHidden(true);
    await expectHeld(page, 0, "while hidden");
    await setHidden(false);
    await expectHeld(page, 1, "when a playing replay is shown again");

    await button(page, "Pause").click();
    await expectHeld(page, 0, "when paused");
    await setHidden(true);
    await setHidden(false);
    await expectHeld(page, 0, "when a paused replay is shown again");
    expect(problems).toEqual([]);
    await page.close();
  });

  it("AC-3: a tap on the map keeps the opening replay's screen on", async () => {
    const { page, problems } = await open("tap");
    await expectAsked(page, "when the opening replay starts");
    await expectHeld(page, 0, "before any tap");

    await page.locator("#map").click();
    await expectHeld(page, 1, "after a tap on the map");
    expect(await button(page, "Pause").isVisible()).toBe(true);
    expect(problems).toEqual([]);
    await page.close();
  });

  it("AC-3: a tap while paused lets a chosen file's replay keep the screen on", async () => {
    const { page, problems } = await open("tap");
    await button(page, "Use my Timeline").click({ trial: true, timeout: 30_000 });
    // Pauses without a tap, so that the only taps are on a paused replay.
    await slider(page).fill("20");
    await button(page, "Play").waitFor();

    await page.locator("#map").click();
    await expect
      .poll(async () => (await read(page)).granted, { message: "locks granted to a paused tap" })
      .toBeGreaterThan(0);
    await expectHeld(page, 0, "after a tap while paused");

    const chooser = page.waitForEvent("filechooser");
    await button(page, "Use my Timeline").click();
    await (await chooser).setFiles(file);
    await button(page, "Pause").waitFor();
    await expectHeld(page, 1, "while the chosen file plays");
    expect(problems).toEqual([]);
    await page.close();
  });

  it.each([
    ["always refuses", "refuse"],
    ["lets go early", "early"],
    ["has no wake lock", "none"],
  ] as const)(
    "AC-4: with a browser that %s, the replay reaches the end without a loop",
    async (_, mode) => {
      const { page, problems } = await open(mode);
      expect(await page.evaluate(() => "wakeLock" in navigator)).toBe(mode !== "none");
      await slider(page).fill("55");
      await button(page, "Play").click();
      await button(page, "Play").waitFor();
      expect(Number(await slider(page).inputValue())).toBe(60);
      await page.waitForTimeout(500);

      const { requests } = await read(page);
      if (mode === "none") expect(requests).toBe(0);
      else {
        // At the start, at the tap on Play and at the new play: never once a frame.
        expect(requests, "requests").toBeGreaterThan(0);
        expect(requests, "requests").toBeLessThanOrEqual(6);
      }
      expect(await page.getByRole("alert").allInnerTexts()).toEqual([]); // none showing
      expect(problems).toEqual([]);
      await page.close();
    },
  );
});
