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
  type Setup,
  type Watched,
} from "../helpers.js";

interface Opened {
  colorScheme?: "light" | "dark";
  reducedMotion?: "reduce";
  clipboard?: boolean;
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
 * request of the page is a GET.
 */
export function servedShell() {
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
    { reducedMotion, before, ...options }: Opened = {},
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
