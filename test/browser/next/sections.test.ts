/**
 * Every section of the workbench (`/workbench?section=<id>`) in a real browser: every state of every
 * component of the kit is there on each of its surfaces, in light and in dark, axe finds nothing,
 * nothing is wider than the page, and only what is live moves by itself. Every test ends by checking
 * that the server's policy was not violated. Each section is also written as a picture to
 * `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { SECTIONS } from "./sections.js";
import { servedSections, settled, state } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const onSection = servedSections();

describe("every state", () => {
  for (const colorScheme of ["light", "dark"] as const)
    it.each(SECTIONS)(
      `$id (${colorScheme}): each state is drawn, and axe finds nothing`,
      async ({ id, surfaces, states, once }) => {
        await onSection(
          id,
          async (page) => {
            const drawnOn = await page.evaluate<string[]>(
              "[...document.querySelectorAll('[data-surface]')].map((e) => e.dataset.surface)",
            );
            expect(drawnOn).toEqual(surfaces);
            for (const [place, surface] of surfaces.entries()) {
              const labels = page.locator(
                `[data-surface="${surface}"] > [role=group] > .bench-state-name`,
              );
              expect(await labels.allTextContents(), surface).toEqual(
                states.filter((name) => place === 0 || name !== once),
              );
            }
            // What appeared with the page (a toast) has come to rest: axe reads colours as drawn.
            await settled(page);
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(SHOTS, `next-${id}-${colorScheme}.png`),
              fullPage: true,
            });
            await page.evaluate(AXE);
            const found = await page.evaluate<string[]>(
              "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
            );
            expect(found).toEqual([]);
            // No part is wider than the page, however long its text.
            expect(
              await page.evaluate<number>(
                "document.documentElement.scrollWidth - document.documentElement.clientWidth",
              ),
            ).toBe(0);
          },
          { colorScheme },
        );
      },
    );

  it("a view's timeline in a narrow pane shows the text of every row in the pane", async () => {
    await onSection("views", async (page) => {
      const pane = page
        .getByRole("region", { name: "Suites as they ended, ready" })
        .locator(".ofs-timeline-text");
      expect(await pane.count()).toBe(2);
      for (const text of await pane.all())
        expect((await text.boundingBox())?.width).toBeGreaterThanOrEqual(96);
      const cut = await page.evaluate<number>(
        "(() => { const list = document.querySelector('[aria-label=\"Suites as they ended, ready\"]'); return list.scrollHeight - list.clientHeight; })()",
      );
      expect(cut).toBe(0);
    });
  });

  it("a view's table shows every header whole, and its cards in one row have one height", async () => {
    await onSection("views", async (page) => {
      const view = state(page, "productivity.view.json, ready");
      const headers = await view
        .getByRole("columnheader")
        .evaluateAll((cells) =>
          cells.map((cell) => {
            // The words, and the edge that nothing may pass.
            const words = cell.querySelector("button") ?? cell;
            const inside = cell.getBoundingClientRect();
            const drawn = words.getBoundingClientRect();
            return {
              text: cell.textContent,
              whole:
                words.scrollWidth <= words.clientWidth &&
                drawn.left >= inside.left &&
                drawn.right <= inside.right,
            };
          }),
        );
      expect(headers).toEqual(
        ["Repository", "Opened", "Shipped", "Shipped a week"].map((text) => ({
          text,
          whole: true,
        })),
      );
      const heights = await view
        .locator(".ofs-grid .kit-box")
        .evaluateAll((cards) =>
          cards.map((card) => card.getBoundingClientRect().height),
        );
      expect(heights).toHaveLength(4);
      expect(new Set(heights).size).toBe(1);
    });
  });

  it("no section is left out of the list", async () => {
    await onSection("button", async (page) => {
      const linked = await page.evaluate<string[]>(
        "[...document.querySelectorAll('.bench-nav a')].map((a) => new URL(a.href).searchParams.get('section')).filter((id) => id !== null)",
      );
      expect(linked).toEqual(SECTIONS.map((section) => section.id));
    });
  });
});

/** The sections with something live on them. */
const LIVE = new Set([
  "button",
  "chart",
  "data-state",
  "filter",
  "heatmap",
  "key-value",
  "metrics-parts",
  "pill",
  "scatter",
  "stat",
  "stat-words",
  "table",
  "timeline",
  "toast",
  "views",
]);

describe("what moves by itself", () => {
  it.each(SECTIONS)(
    "$id: only the mark of what is live, with the steady pulse, and nothing under reduced motion",
    async ({ id }) => {
      const read = `document.getAnimations().map((a) => [
        a.animationName,
        a.effect.getComputedTiming().duration,
        a.effect.getKeyframes()[0].easing,
        a.effect.target.matches('.kit-live[data-state=run]'),
      ])`;
      await onSection(id, async (page) => {
        const live = await page.evaluate<number>(
          "[...document.querySelectorAll('.kit-live')].filter((e) => e.checkVisibility({ visibilityProperty: true })).length",
        );
        expect(live > 0).toBe(LIVE.has(id));
        // A chart is drawn first; once that is over only the pulses are left.
        await settled(page);
        expect(await page.evaluate<unknown[]>(read)).toEqual(
          Array.from({ length: live }, () => [
            "ofs-pulse",
            1200,
            "cubic-bezier(0.45, 0, 0.55, 1)",
            true,
          ]),
        );
      });
      await onSection(
        id,
        async (page) => {
          expect(await page.evaluate<unknown[]>(read)).toEqual([]);
        },
        { reducedMotion: "reduce" },
      );
    },
  );
});
