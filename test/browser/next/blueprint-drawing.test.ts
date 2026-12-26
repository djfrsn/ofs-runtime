// @module-tag ordinary
/**
 * The Blueprint's drawing as it is laid out by a real browser: in a wide window and in one 375
 * wide the path goes down, no card is on another and nothing is cut off, in light and in dark; and
 * the design's sizes. Each is also written as a picture to `test-output/ui-screenshots`.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { beforeAll, describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { boxOf, CARD, opened } from "./blueprint-support.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const { on } = servedShell();
beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

/** What is cut off or lies outside of its card, and what lies on another card. */
const WRONG = `(() => {
  const at = (e) => e.getBoundingClientRect();
  const cards = [...document.querySelectorAll('.kit-diagram-node:not([data-drawn="box"])')];
  const wrong = [];
  for (const card of cards) {
    const box = at(card);
    for (const part of card.querySelectorAll('.kit-diagram-name, .kit-diagram-note, .kit-diagram-marks, .kit-diagram-strip, .kit-diagram-next')) {
      const one = at(part);
      if (one.left < box.left - 1 || one.right > box.right + 1 || one.top < box.top - 1 || one.bottom > box.bottom + 1)
        wrong.push('out of its card: ' + part.textContent);
      if (part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 0)
        wrong.push('cut: ' + part.textContent);
    }
    const words = card.querySelector('.kit-diagram-name');
    const marks = card.querySelector('.kit-diagram-marks');
    if (words !== null && marks !== null && marks.childElementCount > 0) {
      const [a, b] = [at(words), at(marks)];
      if (a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top + 1 && b.bottom > a.top + 1)
        wrong.push('marks on the name: ' + card.textContent);
    }
    for (const other of cards) {
      const two = at(other);
      if (other !== card && box.left < two.right && two.left < box.right && box.top < two.bottom && two.top < box.bottom)
        wrong.push('on another: ' + card.textContent + ' / ' + other.textContent);
    }
  }
  return wrong;
})()`;

const across = (page: Page) =>
  page.evaluate<number>(
    "(() => { const a = document.querySelector('.kit-diagram-area'); return a.scrollWidth - a.clientWidth; })()",
  );

/** The cards that are not wholly between the canvas's two edges. */
const cut = (page: Page) =>
  page.evaluate<string[]>(
    `(() => {
      const area = document.querySelector('.kit-diagram-area').getBoundingClientRect();
      return [...document.querySelectorAll('.kit-diagram-node')]
        .filter((e) => { const b = e.getBoundingClientRect(); return b.left < area.left || b.right > area.right; })
        .map((e) => e.textContent);
    })()`,
  );

describe("the drawing in a wide window and in one 375 wide", () => {
  it.each([
    "overview",
    "landing",
    "groups",
    "three-stages",
    "forty-stages",
    "long-names",
    "checkpoints",
  ])(
    "%s: the path goes down, no card is on another, and nothing is cut off",
    async (state) => {
      await on(`/workbench/shell?state=blueprint/${state}`, (page) =>
        inEachScheme(page, async (colorScheme) => {
          for (const [width, height] of [
            [1440, 900],
            [375, 812],
          ] as const) {
            await page.setViewportSize({ width, height });
            await page.locator(CARD).first().waitFor();
            await settled(page);
            expect(await page.evaluate<string[]>(WRONG)).toEqual([]);
            // Only the room of the lines beside the cards may be wider than a wide canvas.
            if (width === 375) expect(await across(page)).toBe(0);
            else expect(await cut(page)).toEqual([]);
            await page.screenshot({
              path: join(
                SHOTS,
                `next-blueprint-${state}-${width}-${colorScheme}.png`,
              ),
            });
            await page.getByRole("switch", { name: "Show all routes" }).click();
            await page.screenshot({
              path: join(
                SHOTS,
                `next-blueprint-${state}-all-${width}-${colorScheme}.png`,
              ),
            });
            await page.getByRole("switch", { name: "Show all routes" }).click();
          }
        }),
      );
    },
  );

  it("on a phone the panel is a sheet at the bottom, there for what is chosen, and its stage stays in sight", async () => {
    await on("/workbench/shell?state=blueprint/landing", async (page) => {
      await page.setViewportSize({ width: 375, height: 812 });
      // The window had this width when the page was opened.
      await page.reload();
      await page.locator(CARD).first().waitFor();
      await settled(page);
      expect(await page.locator(".kit-inspector").count()).toBe(0);
      await page.locator('[data-id="stage:land"]').click();
      await page.locator(".kit-inspector").waitFor();
      await settled(page);
      const main = await boxOf(page, "main");
      const sheet = await boxOf(page, ".kit-inspector");
      expect(sheet.y + sheet.height).toBe(812);
      expect(sheet.height).toBeLessThanOrEqual(main.height / 2 + 1);
      const land = await boxOf(page, '[data-id="stage:land"]');
      expect(land.y).toBeGreaterThanOrEqual(main.y);
      expect(land.y + land.height).toBeLessThanOrEqual(sheet.y);
    });
  });
});

describe("the design's sizes, in a window 1332 by 836", () => {
  it("the canvas fills the page area, the panel is 340 wide beside it, and a stage of the path is 268 by 46", async () => {
    await on("/workbench/shell?state=blueprint/overview", async (page) => {
      await opened(page);
      const main = await boxOf(page, "main");
      const sidebar = await boxOf(page, ".shell-sidebar");
      const top = await boxOf(page, ".shell-top");
      const canvas = await boxOf(page, ".kit-diagram");
      const panel = await boxOf(page, ".kit-inspector");
      // The hairline at the page area's start is the frame's.
      expect(canvas.x).toBe(main.x + 1);
      expect(main.x).toBe(sidebar.width);
      expect(main.width).toBe(1332 - sidebar.width);
      expect(canvas.y).toBe(top.y + top.height);
      expect(canvas.y + canvas.height).toBe(836);
      // The panel stands at the window's edge, as high as the canvas.
      expect(panel.width).toBe(340);
      expect(panel.x + panel.width).toBe(1332);
      expect([panel.y, panel.height]).toEqual([canvas.y, canvas.height]);
      expect(canvas.x + canvas.width).toBe(panel.x);
      const stage = await boxOf(page, '[data-id="stage:research"]');
      expect([stage.width, stage.height]).toEqual([268, 46]);
      expect(await across(page)).toBe(0);
    });
  });

  it("forty stages: the canvas scrolls and the page does not, and Fit brings all of it into the window", async () => {
    await on("/workbench/shell?state=blueprint/forty-stages", async (page) => {
      await opened(page);
      const over = () =>
        page.evaluate<number[]>(
          "(() => { const a = document.querySelector('.kit-diagram-area'); return [a.scrollWidth - a.clientWidth, a.scrollHeight - a.clientHeight, document.documentElement.scrollHeight - innerHeight]; })()",
        );
      const [wider, down, ofPage] = await over();
      expect(down).toBeGreaterThan(0);
      expect(wider).toBe(0);
      expect(ofPage).toBe(0);
      await page.getByRole("button", { name: "Fit to the window" }).click();
      expect(await over()).toEqual([0, 0, 0]);
      await page.screenshot({
        path: join(SHOTS, "next-blueprint-forty-stages-fit.png"),
      });
    });
  });
});
