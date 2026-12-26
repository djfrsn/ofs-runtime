// @module-tag ordinary
/**
 * The rows of the workers under a stage of the timeline and the cards of its lines, in a real
 * browser over the made-up server: the whole row leads to the stage, by pointer and by keyboard, a
 * finger can hit it, and a line's other facts come under the pointer and the focus. A picture of
 * each goes to `test-output/ui-screenshots`. What each says: `app/src/pages/task/worker-rows.test.tsx`.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import {
  expectRing,
  inEachScheme,
  servedSections,
  settled,
  state,
} from "./support.js";

const { on } = servedShell();
const onSection = servedSections();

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

const worker = (page: Page) =>
  page.getByRole("link", { name: "Open stage, Implement worker" });
const box = async (part: Locator) => {
  const found = await part.boundingBox();
  if (found === null) throw new Error("not drawn");
  return found;
};

it("the row of a worker leads to the stage where it is pressed, at its start and at its end", async () => {
  for (const end of ["start", "end"] as const)
    await at(task("running"), WIDE, async (page) => {
      const row = worker(page);
      expect(await row.getAttribute("href")).toMatch(/\?stage=3$/);
      const { width, height } = await box(row);
      const x = end === "start" ? 3 : width - 3;
      await row.hover({ position: { x, y: height / 2 } });
      if (end === "start") await shoot(page, "hover");
      await row.click({ position: { x, y: height / 2 } });
      await page.locator(".ofs-visit-card").first().waitFor();
    });
});

it("the row takes the focus with a ring, and Enter opens the stage", async () => {
  await at(task("running"), WIDE, async (page) => {
    await page.locator(".ofs-stage-row a.ofs-stage-said").first().focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const row = worker(page);
    expect(await row.evaluate((e) => e === e.ownerDocument.activeElement)).toBe(
      true,
    );
    await expectRing(row, page);
    await shoot(page, "focus");
    await page.keyboard.press("Enter");
    await page.locator(".ofs-visit-card").first().waitFor();
  });
});

it("on a phone the row is as high as a finger needs", async () => {
  await at(task("running"), PHONE, async (page) => {
    const row = worker(page);
    expect((await box(row)).height).toBeGreaterThanOrEqual(HAND);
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

it("several workers are one line that opens to a row for each", async () => {
  await onSection("stage-list", async (page) => {
    const list = state(page, "one worker, and three").first();
    const fold = list.getByRole("button", { name: "3 workers" }).first();
    await fold.scrollIntoViewIfNeeded();
    await shoot(page, "three", list);
    await fold.click();
    await settled(page);
    await list
      .getByRole("link", { name: "Open stage, Security reviewer" })
      .first()
      .waitFor();
    await shoot(page, "three-open", list);
  });
});
