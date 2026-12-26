// @module-tag ordinary
/**
 * The arrow at the end of a stage's row in the timeline, the rows of several workers under it and
 * the cards of its lines, in a real browser over the made-up server: the arrow leads to the stage,
 * by pointer and by keyboard, a finger can hit it, and a line's other facts come under the pointer
 * and the focus. A picture of each goes to `test-output/ui-screenshots`. What each says:
 * `app/src/pages/task/worker-rows.test.tsx`; the line of one worker: `task-worker-talk.test.ts`.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { expectRing, inEachScheme, settled } from "./support.js";

const { on } = servedShell();

const WIDE = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
/** What a finger can hit. */
const HAND = 44;

const at = (
  address: string,
  size: { width: number; height: number },
  body: (page: Page) => Promise<void>,
) =>
  on(address, async (page) => {
    await page.setViewportSize(size);
    await settled(page);
    await body(page);
  });
const task = (name: string) => `/workbench/shell?state=task/${name}`;

async function shoot(page: Page, name: string, part?: Locator) {
  mkdirSync(SHOTS, { recursive: true });
  await inEachScheme(page, async (scheme) => {
    await settled(page);
    const path = join(SHOTS, `next-worker-rows-${name}-${scheme}.png`);
    await (part ?? page).screenshot({ path });
  });
  await page.emulateMedia({ colorScheme: "light" });
  await settled(page);
}

const arrow = (page: Page) =>
  page.getByRole("link", { name: "Open stage, Implement, visit 2" });
const stage = (page: Page) =>
  page.getByRole("button", { name: "Implement: running" });
const box = async (part: Locator) => {
  const found = await part.boundingBox();
  if (found === null) throw new Error("not drawn");
  return found;
};

it("the arrow of a stage leads to its page, folded or open, and its words fold it (AC2)", async () => {
  for (const folded of [false, true])
    await at(task("running"), WIDE, async (page) => {
      if (folded) {
        const { x, y, width, height } = await box(
          page.locator(".ofs-stage-row .ofs-stage-said").last(),
        );
        await page.mouse.click(x + width / 2, y + height / 2);
        await expect
          .poll(() => stage(page).getAttribute("aria-expanded"))
          .toBe("false");
      }
      expect(await arrow(page).getAttribute("href")).toMatch(/\?stage=3$/);
      await arrow(page).hover();
      await shoot(page, folded ? "hover-folded" : "hover");
      await arrow(page).click();
      await page.locator(".ofs-visit-card").first().waitFor();
    });
});

it("the arrow follows the row's name by the keyboard, with a ring, and Enter opens the stage", async () => {
  await at(task("running"), WIDE, async (page) => {
    await stage(page).focus();
    await page.keyboard.press("Tab");
    const row = arrow(page);
    expect(await row.evaluate((e) => e === e.ownerDocument.activeElement)).toBe(
      true,
    );
    await expectRing(row, page);
    await shoot(page, "focus");
    await page.keyboard.press("Enter");
    await page.locator(".ofs-visit-card").first().waitFor();
  });
});

it("on a phone the arrow is as large as a finger needs", async () => {
  await at(task("running"), PHONE, async (page) => {
    const row = arrow(page);
    expect((await box(row)).height).toBeGreaterThanOrEqual(HAND);
    expect((await box(row)).width).toBeGreaterThanOrEqual(HAND);
    await row.scrollIntoViewIfNeeded();
    await shoot(page, "phone");
  });
});

it("a command that waits shows its interval and its next run under the pointer and under the focus", async () => {
  await at(task("landing"), WIDE, async (page) => {
    const line = page.locator(".ofs-wait-state .ofs-says-more");
    const card = page.getByRole("tooltip");
    await line.hover();
    await card.waitFor();
    expect(await card.locator("dt").allTextContents()).toEqual(
      expect.arrayContaining(["Interval", "Runs", "Next run"]),
    );
    await shoot(page, "wait-card");
    await page.mouse.move(0, 0);
    await card.waitFor({ state: "detached" });
    await line.focus();
    await card.waitFor();
    expect(await card.textContent()).toContain("Interval2m");
  });
});
