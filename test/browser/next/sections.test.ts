/**
 * Every section of the workbench (`/workbench?section=<id>`) in a real browser, in light: every
 * state of every component of the kit is there on each of its surfaces, axe finds nothing and
 * nothing is wider than the page (`every-state.ts`; `sections-dark.test.ts` is the same in dark,
 * and `sections-moves.test.ts` holds what moves by itself). Every test ends by checking that the
 * server's policy was not violated.
 */
import { describe, expect, it } from "vitest";
import { everyState } from "./every-state.js";
import { SECTIONS } from "./sections.js";
import { servedSections, state } from "./support.js";

const onSection = servedSections();

everyState(onSection, "light");

describe("every state", () => {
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
      // Each is linked and none besides; their order is the app's own test's.
      expect(linked.toSorted()).toEqual(
        SECTIONS.map((section) => section.id).toSorted(),
      );
    });
  });
});
