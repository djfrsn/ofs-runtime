/** What the browser tests of the Blueprint read of its page: where a thing is, and what is chosen. */
import type { Page } from "playwright";
import { settled } from "./support.js";

/** A stage, a start or an end; a scope that is open is a frame and a head. */
export const CARD = ".kit-diagram-card, .kit-diagram-pill";

export type Box = Record<"x" | "y" | "width" | "height", number>;

export const boxesOf = (page: Page, selector: string) =>
  page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })`,
  );

export async function boxOf(page: Page, selector: string): Promise<Box> {
  const [box] = await boxesOf(page, selector);
  if (box === undefined) throw new Error(`${selector} is not drawn`);
  return box;
}

/** The drawing in the design's window, at rest; `reading` for a test that holds a read of it. */
export const opened = async (page: Page, reading = false) => {
  await page.setViewportSize({ width: 1332, height: 836 });
  await page.locator(CARD).first().waitFor();
  await settled(page, { reading });
};

export const focused = (page: Page) =>
  page.evaluate<string | null>(
    "document.activeElement.getAttribute('data-id')",
  );

export const panelName = (page: Page) =>
  page.locator(".kit-inspector").getAttribute("aria-label");
