/**
 * A pull request where a page names one, in a real browser: its card and the list of its checks by
 * pointer and by keyboard, the room its checks take, and that a card stays inside a phone's window.
 * What is drawn of each state is `sections-pull-mark.ts`; the words are `kit/pull-mark.test.tsx`.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import {
  colour,
  inEachScheme,
  servedSections,
  settled,
  state,
  style,
} from "./support.js";

const onSection = servedSections();
const { on } = servedShell();

const PHONE = { width: 390, height: 844 };

const shot = async (page: Page, name: string) => {
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `next-pull-${name}.png`) });
};

/** The card that is shown is whole inside the window. */
async function expectInside(page: Page): Promise<void> {
  const box = await page.getByRole("tooltip").boundingBox();
  const size = page.viewportSize();
  if (box === null || size === null) throw new Error("no card is drawn");
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height);
}

it("two checks and thirteen take the same room, in the colour of the worst", async () => {
  await onSection("pull-mark", async (page) => {
    await settled(page);
    const counts = state(page, "Two checks and thirteen").getByRole("button");
    expect(await counts.allInnerTexts()).toEqual([
      expect.stringContaining("2/2"),
      expect.stringContaining("12/13"),
    ]);
    const [two, thirteen] = await Promise.all([
      counts.nth(0).boundingBox(),
      counts.nth(1).boundingBox(),
    ]);
    expect(two?.width).toBe(thirteen?.width);
    expect(two?.height).toBe(thirteen?.height);
    const colours = [counts.nth(0), counts.nth(1)].map((one) =>
      style(one.locator(".ofs-pull-tally"), "color"),
    );
    expect(await Promise.all(colours)).toEqual([
      await colour(page, "status-ok-ink"),
      await colour(page, "status-fail"),
    ]);
  });
});

it("the card and the list of checks are shown by pointer and by keyboard, and Escape closes them", async () => {
  await on("/workbench/shell?state=tasks/one-of-each", async (page) => {
    await settled(page);
    const mark = page.getByRole("link", { name: /^Pull request 143, / });
    const card = page.getByRole("tooltip");
    await mark.hover();
    await expect.poll(() => card.innerText()).toMatch(/Checks running/);
    await settled(page);
    await inEachScheme(page, async (scheme) => {
      await settled(page);
      await shot(page, `card-${scheme}`);
    });
    await expectInside(page);
    await page.keyboard.press("Escape");
    await expect.poll(() => card.count()).toBe(0);
    await page.mouse.move(0, 0);
    // From the row's own link the next stop is the mark, and then its checks.
    await page.getByRole("link", { name: /price-rounding/ }).focus();
    await page.keyboard.press("Tab");
    await expect.poll(() => card.innerText()).toMatch(/ofs\/checkout-limits/);
    await page.keyboard.press("Tab");
    await expect.poll(() => card.innerText()).toMatch(/unit-tests/);
    await settled(page);
    await shot(page, "checks");
    await page.keyboard.press("Escape");
    await expect.poll(() => card.count()).toBe(0);
  });
});

it.each(["tasks/one-of-each", "inbox/waiting", "dashboard/one-of-each"])(
  "%s on a phone: the marks and their cards stay inside the window",
  async (page) => {
    await on(
      `/workbench/shell?state=${page}`,
      async (open) => {
        await settled(open);
        const marks = open.getByRole("link", { name: /^Pull request / });
        expect(await marks.count()).toBeGreaterThan(0);
        for (const mark of await marks.all()) {
          await mark.focus();
          await open.getByRole("tooltip").waitFor();
          await settled(open);
          await expectInside(open);
          await open.keyboard.press("Escape");
          await expect.poll(() => open.getByRole("tooltip").count()).toBe(0);
        }
        await inEachScheme(open, async (scheme) => {
          await settled(open);
          await shot(open, `${page.replace("/", "-")}-phone-${scheme}`);
        });
      },
      { before: (open) => open.setViewportSize(PHONE) },
    );
  },
);
