/**
 * The first half of the workbench's sections (`/workbench?section=<id>`) in a real browser, in
 * light: every state of every component of the kit is there on each of its surfaces, axe finds
 * nothing, nothing is wider than the page, each control is large enough to hit, and only what is
 * live moves by itself (`every-state-light.ts`). The other half is in `sections-second.test.ts`;
 * `sections-dark.test.ts` and `sections-dark-second.test.ts` are the halves in dark. Then what is
 * checked once: two views, and that the workbench links to every section of the list. Every test
 * ends by checking that the server's policy was not violated.
 */
import { describe, expect, it } from "vitest";
import { everyStateInLight } from "./every-state-light.js";
import { FIRST_HALF, SECTIONS } from "./sections.js";
import { servedSections, state } from "./support.js";

const onSection = servedSections({ onePage: true });

everyStateInLight(onSection, FIRST_HALF);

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
