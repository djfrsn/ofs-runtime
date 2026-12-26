// @module-tag ordinary
/**
 * The Blueprint as a real browser lays it out: what a card may never be under, the size it opens in,
 * and that nothing moves or is cut. How the lines run is tested on the layout itself
 * (`app/src/pages/blueprint/layout/`).
 */
import type { Page } from "playwright";
import { expect, it } from "vitest";
import { boxesOf, boxOf, CARD } from "./blueprint-support.js";
import { servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const { on } = servedShell();

const at = (state: string) => `/workbench/shell?state=blueprint/${state}`;
const SCALE = ".kit-diagram-scale";

/** The state in a window as wide as the drawing was compared in. */
async function sized(page: Page, width = 1356, height = 860) {
  await page.setViewportSize({ width, height });
  await page.locator(CARD).first().waitFor();
  await settled(page);
}

it("a card that is scrolled past the switch is never under it, in both widths", async () => {
  await on(at("forty-stages"), async (page) => {
    for (const [width, height] of [
      [1356, 860],
      [375, 812],
    ] as const) {
      await sized(page, width, height);
      const switchBox = await boxOf(
        page,
        '.kit-diagram-float[data-at="start"]',
      );
      const area = await boxOf(page, ".kit-diagram-area");
      // What scrolls is cut at the area's edge, and the switch is over that edge.
      expect(switchBox.y + switchBox.height).toBeLessThanOrEqual(area.y);
      for (const top of [90, 130, 400]) {
        await page.evaluate(
          `document.querySelector('.kit-diagram-area').scrollTop = ${top}`,
        );
        const hidden = await page.evaluate<number>(
          `(() => {
            const area = document.querySelector('.kit-diagram-area').getBoundingClientRect();
            return [...document.querySelectorAll('.kit-diagram-card')].filter((card) => {
              const { x, y, bottom } = card.getBoundingClientRect();
              const seen = Math.max(y, area.y) + 3;
              if (seen >= bottom || seen >= area.y + 200) return false;
              return !card.contains(document.elementFromPoint(x + 20, seen));
            }).length;
          })()`,
        );
        expect(hidden).toBe(0);
      }
    }
  });
});

it("the factory that lands its work opens at 100% with every card whole beside the panel", async () => {
  await on(at("landing"), async (page) => {
    await sized(page);
    const scale = () => page.locator(SCALE).innerText();
    expect(await scale()).toBe("100%");
    const canvas = await boxOf(page, ".kit-diagram-area");
    const panel = await boxOf(page, ".kit-inspector");
    expect(canvas.x + canvas.width).toBeLessThanOrEqual(panel.x);
    for (const card of await boxesOf(page, ".kit-diagram-card")) {
      expect(card.x).toBeGreaterThanOrEqual(canvas.x);
      expect(card.x + card.width).toBeLessThanOrEqual(canvas.x + canvas.width);
    }
  });
});

it("no card and no frame moves when every route is drawn, in both widths", async () => {
  for (const state of ["landing", "overview", "groups", "forty-stages"])
    await on(at(state), async (page) => {
      for (const [width, height] of [
        [1356, 860],
        [375, 812],
      ] as const) {
        await sized(page, width, height);
        const places = () =>
          boxesOf(page, ".kit-diagram-node, .kit-diagram-frame");
        const lines = () => page.locator(".kit-diagram-line").count();
        const before = await places();
        const few = await lines();
        const all = page.getByRole("switch", { name: "Show all routes" });
        await all.click();
        expect(await lines()).toBeGreaterThan(few);
        expect(await places()).toEqual(before);
        await all.click();
      }
    });
});

it("in a window 375 wide every card of the path has one row, and none is cut", async () => {
  await on(at("landing"), async (page) => {
    await sized(page, 375, 812);
    // The window had this width when the page was opened.
    await page.reload();
    await sized(page, 375, 812);
    const cards = await page.evaluate<[string, number, number][]>(
      `[...document.querySelectorAll('.kit-diagram-face')].map((face) => {
        const inner = [...face.querySelectorAll('.kit-diagram-name, .kit-diagram-next, .kit-diagram-mark')];
        const middles = inner.map((e) => { const r = e.getBoundingClientRect(); return r.y + r.height / 2; });
        return [face.textContent, Math.max(...middles) - Math.min(...middles), face.scrollWidth - face.clientWidth];
      })`,
    );
    expect(cards.length).toBeGreaterThan(0);
    for (const [words, apart, over] of cards) {
      expect([words, apart < 6, over]).toEqual([words, true, 0]);
    }
  });
});

it("the pointer on a mark shows its words, clear of the mark", async () => {
  await on(at("landing"), async (page) => {
    await sized(page);
    const mark = page
      .locator('[data-id="stage:review"] .kit-diagram-mark')
      .last();
    await mark.hover();
    const words = page.getByRole("tooltip", { name: /ways? back$/ });
    await words.waitFor();
    await settled(page);
    const [tip, box] = [await words.boundingBox(), await mark.boundingBox()];
    if (tip === null || box === null) throw new Error("not drawn");
    expect(tip.y >= box.y + box.height || tip.y + tip.height <= box.y).toBe(
      true,
    );
  });
});
