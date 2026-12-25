/**
 * Every section of the workbench (`/workbench?section=<id>`) in a real browser, in light: every
 * state of every component of the kit is there on each of its surfaces, axe finds nothing and
 * nothing is wider than the page (`every-state.ts`; `sections-dark.test.ts` and
 * `sections-dark-second.test.ts` are the same in dark, half of the sections each).
 * On the same visit, at rest: each control is large enough to hit, and only what is live moves by
 * itself (`sections-moves.test.ts` holds that nothing does under reduced motion). Every test ends
 * by checking that the server's policy was not violated.
 */
import { describe, expect, it } from "vitest";
import { everyState } from "./every-state.js";
import { SECTIONS } from "./sections.js";
import { servedSections, state } from "./support.js";

const onSection = servedSections({ onePage: true });

/** How many marks of something live the section shows, by section: counted as the page appears. */
const liveMarks = new Map<string, number>();

/** Everything that moves by itself, as the page has it. Also read by `sections-moves.test.ts`. */
const MOVING = `document.getAnimations().map((a) => [
  a.animationName,
  a.effect.getComputedTiming().duration,
  a.effect.getKeyframes()[0].easing,
  a.effect.target.matches('.kit-live[data-state=run]'),
])`;

everyState(onSection, "light", SECTIONS, {
  says: ", each control is at least 28 pixels, and only the mark of what is live moves, with the steady pulse",
  first: async (page, { id, live: expected = false }) => {
    const live = await page.evaluate<number>(
      "[...document.querySelectorAll('.kit-live')].filter((e) => e.checkVisibility({ visibilityProperty: true })).length",
    );
    expect(live > 0).toBe(expected);
    liveMarks.set(id, live);
  },
  atRest: async (page, { id }) => {
    // Also the controls a Tab does not stop at. What rises into place is moved by a transform,
    // and the box of what is moved is a fraction of a pixel off its size (27.99994 for 28)
    // until it has come to rest.
    const small = await page.evaluate<string[]>(
      `[...document.querySelectorAll('.bench-component :is(button, input:not([aria-hidden=true]), textarea, [role=option])')]
        .map((e) => ({ e, box: (e.closest('label') ?? e).getBoundingClientRect() }))
        .filter(({ box }) => box.width < 28 || box.height < 28).map(({ e }) => e.outerHTML)`,
    );
    expect(small, id).toEqual([]);
    // A chart is drawn first; once that is over only the pulses are left.
    expect(await page.evaluate<unknown[]>(MOVING)).toEqual(
      Array.from({ length: liveMarks.get(id) ?? 0 }, () => [
        "ofs-pulse",
        1200,
        "cubic-bezier(0.45, 0, 0.55, 1)",
        true,
      ]),
    );
  },
});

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
