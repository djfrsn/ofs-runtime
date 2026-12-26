/**
 * Shared by the browser tests of the control room's frame (`app/src/shell/`): the server over the
 * fixture home, a strict page on it, and a state of the frame over its made-up server.
 */
import type { Page } from "playwright";
import { afterAll, beforeAll, expect } from "vitest";
import {
  expectClean,
  setup,
  watchedPage,
  withExperimental,
  type Setup,
  type Watched,
} from "../helpers.js";
import { settled } from "./support.js";

interface Opened {
  colorScheme?: "light" | "dark";
  reducedMotion?: "reduce";
  clipboard?: boolean;
  /** The browser has the experimental features switched on. */
  experimental?: boolean;
  /** Runs before the page is opened. */
  before?: (page: Page) => Promise<void>;
}

/** The page has drawn its frame, in its own type. */
export async function framed(page: Page): Promise<void> {
  await page.locator(".shell-top").waitFor();
  await page.evaluate("document.fonts.ready.then(() => 0)");
}

/**
 * Serves the control room for the tests of a file. `on` opens an address of it, runs `body`, and
 * checks that nothing broke the policy, was logged as an error or changed the runtime: every
 * request of the page is a GET. With `experimental` every test of the file has the experimental
 * features switched on, for a file that is about one of them.
 */
export function servedShell({ experimental: always = false } = {}) {
  let s: Setup;
  beforeAll(async () => {
    s = await setup();
  }, 120_000);
  afterAll(async () => {
    await s?.close();
  });
  const on = async (
    address: string,
    body: (page: Page, w: Watched) => Promise<void>,
    { reducedMotion, before, experimental = always, ...options }: Opened = {},
  ): Promise<void> => {
    const w = await watchedPage(s, options);
    try {
      const changing: string[] = [];
      w.page.on("request", (request) => {
        if (request.method() !== "GET")
          changing.push(`${request.method()} ${request.url()}`);
      });
      await w.page.setViewportSize({ width: 1280, height: 860 });
      if (reducedMotion !== undefined)
        await w.page.emulateMedia({ reducedMotion });
      if (experimental) await withExperimental(w.page);
      await before?.(w.page);
      await w.page.goto(s.base + address);
      await framed(w.page);
      await body(w.page, w);
      expect(changing).toEqual([]);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  };
  return {
    on,
    /** The setup, once the tests run. */
    served: () => s,
    /** The id of a factory of the fixture home. */
    factory: (name: string): string => {
      const found = s.home.factories().find((one) => one.name === name);
      if (found === undefined) throw new Error(`the fixture has no ${name}`);
      return found.id;
    },
  };
}

/** A task's name in the heading of its page, without what is said there of one that has no title yet. */
export const nameInHeading = (page: Page) =>
  page
    .locator(".ofs-record-page-head h1")
    .evaluate((heading) => heading.firstChild?.textContent ?? "");

/** The path the page is at. */
export const pathOf = (page: Page) => new URL(page.url()).pathname;

/** Where an element is and how large. */
export async function boxOf(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  if (box === null) throw new Error(`${selector} is not drawn`);
  return box;
}

/** In pixels: a narrower page has the task's path under its timeline, out of sight. */
const ONE_COLUMN = 1220;

/**
 * Opens the stages before the one a task is in, as a person does: by the steps of its path, and
 * where the path is out of sight by the row at the timeline's start. By the path their rows are open
 * too; by that row each of them is closed. By the keyboard, so that a focus after it shows.
 */
export async function openEarlier(page: Page): Promise<void> {
  await page.locator(".ofs-stages").first().waitFor();
  await settled(page);
  const row = page.getByRole("button", { name: /^\d+ earlier stages?$/ });
  const rest = page.locator(".ofs-path-rest button[aria-expanded=false]");
  if ((page.viewportSize()?.width ?? 0) < ONE_COLUMN) {
    if ((await row.count()) > 0) await row.press("Enter");
  } else {
    // Those between the first and the current one, and those ahead, where one may have run before.
    for (const fold of (await rest.all()).toReversed())
      await fold.press("Enter");
    const steps = page.locator("button.ofs-path-step[aria-expanded=false]");
    // From the last: one that is open is no longer among them.
    for (const step of (await steps.all()).toReversed())
      await step.press("Enter");
  }
  await settled(page);
}

/** Opens the runtime's log on the page of a stage, whose row is closed until a person opens it. */
export async function openActivity(page: Page): Promise<void> {
  const row = page.getByRole("button", { name: "Activity", exact: true });
  await row.waitFor();
  if ((await row.getAttribute("aria-expanded")) === "false") await row.click();
  await page.locator(".ofs-activity").waitFor();
}
