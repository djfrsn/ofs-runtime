/**
 * The controls of the new control room (`app/src/kit/`), in a real browser, each on its section of
 * the workbench: every state is there in light and in dark, axe finds nothing, and nothing shifts.
 * How they move and how the keyboard works them is in `controls-motion.test.ts` and
 * `controls-keyboard.test.ts`. Every test ends by checking that the server's policy was not
 * violated. Each section is also written as a picture to `test-output/ui-screenshots`, for a person
 * to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Locator } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import {
  colour,
  SECTIONS,
  servedSections,
  settled,
  state,
  style,
} from "./controls-support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const onSection = servedSections();

const width = async (part: Locator) => (await part.boundingBox())?.width;

describe("every state, in light and in dark", () => {
  for (const colorScheme of ["light", "dark"] as const)
    it.each(SECTIONS)(
      `$id (${colorScheme}): each state is drawn, and axe finds nothing`,
      async ({ id, surfaces, states }) => {
        await onSection(
          id,
          async (page) => {
            for (const name of states) {
              const drawn = page.getByRole("group", { name, exact: true });
              expect(await drawn.count(), name).toBe(surfaces);
              expect(
                (await drawn.first().boundingBox())?.height,
                name,
              ).toBeGreaterThan(20);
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
          },
          { colorScheme },
        );
      },
    );

  it("no state is left out of the list, and no section", async () => {
    for (const { id, states } of SECTIONS)
      await onSection(id, async (page) => {
        const drawn = await page.evaluate<string[]>(
          "[...new Set([...document.querySelectorAll('.bench-state')].map((e) => e.getAttribute('aria-label')))]",
        );
        const extra = id === "select" ? ["open"] : [];
        expect(drawn.toSorted(), id).toEqual([...states, ...extra].toSorted());
        const linked = await page.evaluate<string[]>(
          "[...document.querySelectorAll('.bench-nav a')].map((a) => new URL(a.href).searchParams.get('section')).filter((id) => id !== null)",
        );
        expect(linked).toEqual(SECTIONS.map((section) => section.id));
      });
  });
});

describe("nothing shifts", () => {
  it("a count and a time keep their width when their digits change", async () => {
    await onSection("pill", async (page) => {
      const count = state(page, "count").locator(".kit-count");
      expect(await style(count, "font-variant-numeric")).toBe("tabular-nums");
      const first = await width(count);
      // 8, 9, 10, 11.
      for (const digits of ["9", "10", "11"]) {
        await state(page, "count").getByRole("button").click();
        expect(await count.textContent()).toBe(`${digits} open gates`);
        expect(await width(count), digits).toBe(first);
      }
    });
    await onSection("data-state", async (page) => {
      const time = state(page, "stale").locator("time");
      expect(await style(time, "font-variant-numeric")).toBe("tabular-nums");
      const [text, first] = [await time.textContent(), await width(time)];
      await state(page, "stale").getByRole("button").click();
      expect(await time.textContent()).not.toBe(text);
      expect(await width(time)).toBe(first);
    });
  });

  it("a button that starts to work keeps its width", async () => {
    await onSection("button", async (page) => {
      const saves = state(page, "turns to loading and back");
      const button = saves.getByRole("button").first();
      const before = await width(button);
      await saves.getByRole("button", { name: "Turn" }).click();
      expect(await button.getAttribute("aria-busy")).toBe("true");
      expect(await width(button)).toBe(before);
    });
  });

  it("what is loaded takes the space that was held for it", async () => {
    await onSection("data-state", async (page) => {
      const view = state(page, "loading").locator("[data-part=view]");
      await view.getByRole("status").waitFor();
      const before = await view.boundingBox();
      await state(page, "loading").getByRole("button").click();
      await view.getByText("Fix login").waitFor();
      expect(await view.boundingBox()).toEqual(before);
    });
  });

  it("a toast that arrives moves none that is there", async () => {
    await onSection("toast", async (page) => {
      await settled(page);
      const show = state(page, "arrives").getByRole("button").first();
      const toasts = page
        .getByRole("region", { name: "Toasts that arrive" })
        .locator(".kit-toast");
      await show.click();
      await toasts.waitFor();
      await settled(page);
      const before = await toasts.last().boundingBox();
      // More than are shown at once: the one that is hidden keeps its place too.
      for (const many of [2, 3, 4, 5, 6]) {
        await show.click();
        await expect.poll(() => toasts.count()).toBe(many);
        expect(await toasts.last().boundingBox()).toEqual(before);
      }
    });
  });

  it("an option card that is chosen has the heavier edge and keeps its size", async () => {
    await onSection("choice", async (page) => {
      const group = state(page, "option card, one selected, rest");
      const card = group.locator("label").nth(1);
      // A click would scroll to it.
      await card.scrollIntoViewIfNeeded();
      const before = await card.boundingBox();
      await card.click();
      expect(await card.boundingBox()).toEqual(before);
      expect(await style(card, "border-top-color", "::after")).toBe(
        await colour(page, "ink-900"),
      );
    });
  });
});
