// @module-tag ordinary
/**
 * The page a stage opens, in a real browser: its conversation opens in place under its row, by the
 * pointer and by the keyboard, in an area of its own height that scrolls and leaves the page as
 * long as it was; it begins at the start of a stage that has ended and at the newest entry of one
 * that is at work, which it follows until the reader scrolls up; and the address says that it is
 * open. In light, in dark, at the width of a phone and by the keyboard alone.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { describe, expect, it } from "vitest";
import { taskId } from "./fixture.js";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const { on, served, factory } = servedShell();

const WIDE = { width: 1332, height: 900 };
const TALL = { width: 1332, height: 1400 };
const PHONE = { width: 390, height: 844 };

const at = (
  state: string,
  size: { width: number; height: number },
  body: (page: Page) => Promise<void>,
  colorScheme: "light" | "dark" = "light",
) =>
  on(
    `/workbench/shell?state=task/${state}`,
    async (page) => {
      await page.locator(".ofs-talk").waitFor();
      await settled(page);
      await body(page);
    },
    { colorScheme, before: (page) => page.setViewportSize(size) },
  );

const row = (page: Page) => page.getByRole("button", { name: /^Conversation/ });

const AREA = ".ofs-talk-area .ofs-window";

interface Window {
  readonly top: number;
  readonly height: number;
  readonly all: number;
}

const windowOf = (page: Page): Promise<Window> =>
  page.locator(AREA).evaluate((e) => ({
    top: Math.round(e.scrollTop),
    height: Math.round(e.getBoundingClientRect().height),
    all: e.scrollHeight,
  }));

const hasFocus = (part: Locator) =>
  part.evaluate((e) => e === e.ownerDocument.activeElement);

const atEnd = ({ top, height, all }: Window) => all - top - height <= 2;

async function shoot(page: Page, name: string): Promise<void> {
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `next-stage-page-${name}.png`) });
}

describe("the conversation on the page of a stage", () => {
  it.each([
    // 640 px is the most; of a lower window it is 68 of each 100.
    ["a tall window", TALL, "light", 640],
    ["a lower window", WIDE, "dark", 612],
    // 70 of each 100 on a phone.
    ["a phone", PHONE, "light", 590],
    ["a phone in the dark", PHONE, "dark", 590],
  ] as const)(
    "%s: it is no higher than its room and scrolls inside, from its start",
    async (_name, size, scheme, most) => {
      await at(
        "visit-long",
        size,
        async (page) => {
          await row(page).click();
          await page.locator(".ofs-talk-said").first().waitFor();
          await settled(page);
          const area = await windowOf(page);
          expect(area.top).toBe(0);
          expect(area.all).toBeGreaterThan(most * 2);
          expect(area.height).toBeLessThanOrEqual(most + 1);
          expect(area.height).toBeGreaterThan(most - 20);
          expect(await page.locator(AREA).innerText()).toMatch(
            /Implement the spec/,
          );
          // Nothing of it reaches past the page.
          expect(
            await page.evaluate<number>(
              "document.documentElement.scrollWidth - document.documentElement.clientWidth",
            ),
          ).toBe(0);
          // What comes after it is right under it: the page is longer by the area and no more.
          const under = await page.evaluate<number>(
            "document.querySelector('.ofs-talk').nextElementSibling.getBoundingClientRect().top - document.querySelector('.ofs-talk-area').getBoundingClientRect().bottom",
          );
          expect(under).toBeLessThan(40);
          await shoot(page, `open-${size.width}x${size.height}-${scheme}`);
        },
        scheme,
      );
    },
  );

  it("opens and closes by the keyboard with the focus on its row, and scrolls by it", async () => {
    await at("visit-long", WIDE, async (page) => {
      const isFocused = () => hasFocus(row(page));
      await row(page).focus();
      await page.keyboard.press("Enter");
      await page.locator(".ofs-talk-said").first().waitFor();
      expect(await row(page).getAttribute("aria-expanded")).toBe("true");
      expect(await isFocused()).toBe(true);
      await settled(page);
      // The next stop of the keyboard is the area, which scrolls by its keys.
      await page.keyboard.press("Tab");
      expect(await hasFocus(page.locator(AREA))).toBe(true);
      await page.keyboard.press("PageDown");
      await expect
        .poll(async () => (await windowOf(page)).top)
        .toBeGreaterThan(100);
      await page.keyboard.press("Shift+Tab");
      expect(await isFocused()).toBe(true);
      await page.keyboard.press("Space");
      await expect.poll(() => page.locator(AREA).count()).toBe(0);
      expect(await isFocused()).toBe(true);
    });
  });

  it("of a stage at work begins at the newest entry, and stays where the reader scrolled to", async () => {
    await at("visit-talk-running", WIDE, async (page) => {
      await page.locator(".ofs-talk-did[data-tone=now]").waitFor();
      await settled(page);
      await expect.poll(async () => atEnd(await windowOf(page))).toBe(true);
      expect((await windowOf(page)).top).toBeGreaterThan(500);
      await shoot(page, "running-open");
      await page.locator(AREA).hover();
      await page.mouse.wheel(0, -400);
      await expect.poll(async () => atEnd(await windowOf(page))).toBe(false);
      await settled(page);
      const { top } = await windowOf(page);
      // The page asks again for what is newest; a reader who scrolled up stays there.
      await page.getByRole("button", { name: "A gate opens" }).click();
      await settled(page);
      expect((await windowOf(page)).top).toBe(top);
    });
  });
});

describe("the address of a conversation, over the fixture home", () => {
  it("says that it is open, opens it when it is loaded, and leads back past it", async () => {
    const task = `/${factory("storefront")}/tasks/${taskId(served(), "running")}`;
    await on(`${task}?stage=1`, async (page) => {
      const search = () => page.evaluate<string>("location.search");
      await row(page).waitFor();
      const entries = await page.evaluate<number>("history.length");
      await row(page).click();
      await expect.poll(search).toBe("?stage=1&conversation=open");
      await page.reload();
      await page.locator(AREA).waitFor();
      expect(await row(page).getAttribute("aria-expanded")).toBe("true");
      await row(page).click();
      await expect.poll(search).toBe("?stage=1");
      expect(await page.locator(AREA).count()).toBe(0);
      // It is one page, open or closed: each opening is no step of the way back.
      expect(await page.evaluate<number>("history.length")).toBe(entries);
    });
  });
});

describe("the rows of the page of a stage", () => {
  it("are all closed, and each opens by the keyboard", async () => {
    await at("visit", TALL, async (page) => {
      const main = page.locator("main");
      expect(await main.locator("[aria-expanded=true]").count()).toBe(0);
      const closed = await main.locator("[aria-expanded]").all();
      // The conversation, three files, two checks, the requests, the commits, the activity.
      expect(closed).toHaveLength(9);
      // From the last: what a row opens to may have rows of its own.
      for (const one of closed.toReversed()) {
        await one.focus();
        await page.keyboard.press("Enter");
        expect(await one.getAttribute("aria-expanded")).toBe("true");
      }
      await settled(page);
      await shoot(page, "all-open");
    });
  });
});
