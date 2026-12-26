// @module-tag ordinary
/**
 * The Blueprint against its drawing, as a real browser lays it out: what a card may never be under,
 * the size it opens in, and the sizes and the colours of its lines, frames and marks. How the lines
 * run is tested on the layout itself (`app/src/pages/blueprint/layout/`).
 */
import type { Page } from "playwright";
import { expect, it } from "vitest";
import { boxesOf, boxOf, CARD } from "./blueprint-support.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const { on } = servedShell();

const at = (state: string) => `/workbench/shell?state=blueprint/${state}`;
const SCALE = ".kit-diagram-scale";
const FRAME = ".kit-diagram-frame";

/** The state in a window as wide as the drawing was compared in. */
async function sized(page: Page, width = 1356, height = 860) {
  await page.setViewportSize({ width, height });
  await page.locator(CARD).first().waitFor();
  await settled(page);
}

const style = (page: Page, selector: string, name: string, pseudo = "") =>
  page.evaluate<string>(
    `getComputedStyle(document.querySelector('${selector}'), '${pseudo}').getPropertyValue('${name}')`,
  );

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

it("the factory that lands its work opens at 100% with every card whole beside the panel, and is sized by 10% up to 150%", async () => {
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
    const larger = page.getByRole("button", { name: "Zoom in" });
    const met: string[] = [];
    while (await larger.isEnabled()) {
      await larger.click();
      met.push(await scale());
    }
    expect(met).toEqual(["110%", "120%", "130%", "140%", "150%"]);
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
    expect(cards).toHaveLength(12);
    for (const [words, apart, over] of cards) {
      expect([words, apart < 6, over]).toEqual([words, true, 0]);
    }
  });
});

it("the lines and the waiting square have the drawing's colours and sizes, in light and in dark", async () => {
  await on(at("landing"), (page) =>
    inEachScheme(page, async (colorScheme) => {
      await sized(page);
      const dark = colorScheme === "dark";
      const path = '.kit-diagram-line[data-look="path"]';
      const detour = '.kit-diagram-line[data-look="side"]';
      expect(await style(page, path, "stroke")).toBe(
        dark ? "rgb(143, 141, 148)" : "rgb(111, 109, 115)",
      );
      expect(await style(page, detour, "stroke")).toBe(
        dark ? "rgb(95, 93, 101)" : "rgb(161, 159, 166)",
      );
      expect(await style(page, path, "stroke-width")).toBe("2px");
      expect(await style(page, detour, "stroke-width")).toBe("1.5px");
      expect(
        await style(
          page,
          '.kit-diagram-mark[data-now="wait"]',
          "background-color",
          "::before",
        ),
      ).toBe(dark ? "rgb(251, 191, 36)" : "rgb(217, 138, 0)");
      expect(
        await page.evaluate<string[]>(
          "[...new Set([...document.querySelectorAll('.kit-diagram-arrow path')].map((e) => e.getAttribute('d')))]",
        ),
      ).toEqual(["M0 0 5.5 3 0 6z"]);
      expect(await style(page, ".kit-diagram-card", "border-radius")).toBe(
        "11px",
      );
    }),
  );
});

it("a scope is a frame without a fill, its button right after its name; closed, a card with its count beside its name and a hand", async () => {
  await on(at("overview"), (page) =>
    inEachScheme(page, async () => {
      await sized(page);
      expect(await style(page, FRAME, "background-color")).toBe(
        "rgba(0, 0, 0, 0)",
      );
      expect(await style(page, FRAME, "border-top-color")).toBe(
        await style(page, '.kit-diagram-line[data-look="path"]', "stroke"),
      );
      const name = await boxOf(page, ".kit-diagram-head .kit-diagram-name");
      const icon = await boxOf(page, ".kit-diagram-toggle .kit-icon");
      expect(icon.x - name.x - name.width).toBeCloseTo(7, 0);
      const toggle = page.locator(".kit-diagram-toggle");
      await toggle.focus();
      await page.keyboard.press("Enter");
      await expect.poll(() => page.locator(FRAME).count()).toBe(0);
      const card = '[data-id="stage:work"]';
      expect(await page.locator(`${card} .kit-stage-tile`).count()).toBe(0);
      expect(await page.locator(`${card} [data-hand="true"]`).count()).toBe(1);
      const title = await boxOf(page, `${card} .kit-diagram-name`);
      const note = await boxOf(page, `${card} .kit-diagram-note`);
      expect(note.x).toBeGreaterThan(title.x + title.width);
      expect(note.y).toBeLessThan(title.y + title.height);
      expect(await page.locator(card).innerText()).toContain("5 stages");
      await toggle.focus();
      await page.keyboard.press("Enter");
      await page.locator(FRAME).waitFor();
    }),
  );
});

it("a mark says its words under it", async () => {
  await on(at("landing"), async (page) => {
    await sized(page);
    const mark = page
      .locator('[data-id="stage:review"] .kit-diagram-mark')
      .last();
    await mark.hover();
    const words = page.getByRole("tooltip", {
      name: "1 way back",
      exact: true,
    });
    await words.waitFor();
    await settled(page);
    const [tip, box] = [await words.boundingBox(), await mark.boundingBox()];
    if (tip === null || box === null) throw new Error("not drawn");
    expect(tip.y).toBeGreaterThanOrEqual(box.y + box.height);
  });
});
